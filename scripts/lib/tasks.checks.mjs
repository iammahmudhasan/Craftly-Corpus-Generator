/**
 * Checks for coding-task packages (ADR 0014): GitHub OIDC runner auth, the package
 * header reader, router wiring, download-link custody and the coding_tasks SQL.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { webcrypto } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function bundle(tempRoot, entry, name) {
  const outfile = path.join(tempRoot, name);
  await build({ entryPoints: [path.resolve(entry)], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}

/** Minimal stored (uncompressed) ZIP writer. */
function zipStore(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name);
    const data = Buffer.from(text);
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6); local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE((0o100644 << 16) >>> 0, 38); central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  const n = Object.keys(entries).length;
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(n, 8); eocd.writeUInt16LE(n, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]));
}

async function oidcChecks(m) {
  const { privateKey, publicKey } = await webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await webcrypto.subtle.exportKey('jwk', publicKey)), kid: 'k1' };
  const fetchJwks = async () => ({ keys: [jwk] });
  const now = 1_800_000_000;
  const good = {
    iss: m.OIDC_ISSUER, aud: m.TASK_RUNNER_AUDIENCE, exp: now + 300, nbf: now - 10, iat: now - 10,
    repository: m.TASK_RUNNER_REPOSITORY, repository_id: m.TASK_RUNNER_REPOSITORY_ID, repository_owner_id: m.TASK_RUNNER_OWNER_ID,
    ref: 'refs/heads/main', workflow_ref: `${m.TASK_RUNNER_REPOSITORY}/${m.TASK_RUNNER_WORKFLOW}@refs/heads/main`,
    event_name: 'schedule', run_id: '42', run_attempt: '1', sha: 'abc',
  };
  const sign = async (claims, header = { alg: 'RS256', kid: 'k1', typ: 'JWT' }, key = privateKey) => {
    const h = b64url(JSON.stringify(header));
    const p = b64url(JSON.stringify(claims));
    const sig = await webcrypto.subtle.sign('RSASSA-PKCS1-v1_5', key, Buffer.from(`${h}.${p}`));
    return `${h}.${p}.${b64url(sig)}`;
  };
  const verify = async (token) => { m.resetJwksCache(); return m.verifyGithubOidc(token, fetchJwks, now * 1000); };

  const ok = await verify(await sign(good));
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.deepEqual(ok.claims, { repository: m.TASK_RUNNER_REPOSITORY, run_id: '42', run_attempt: '1', sha: 'abc', event_name: 'schedule' });
  assert.equal(m.looksLikeGithubOidc(await sign(good)), true);
  assert.equal(m.looksLikeGithubOidc('cfk_abc'), false);
  assert.equal(m.looksLikeGithubOidc(await sign({ ...good, iss: 'https://evil' })), false);

  const bad = [
    [{ aud: 'other' }, 'wrong audience'],
    [{ exp: now - 120 }, 'token expired'],
    [{ nbf: now + 600 }, 'token not yet valid'],
    [{ repository_id: '1' }, 'wrong repository'],
    [{ repository_owner_id: '1' }, 'wrong repository owner'],
    [{ ref: 'refs/heads/feature' }, 'not the main branch'],
    [{ workflow_ref: `${m.TASK_RUNNER_REPOSITORY}/.github/workflows/ci.yml@refs/heads/main` }, 'not the task-validate workflow'],
    [{ event_name: 'pull_request' }, 'not a scheduled or manual run'],
  ];
  for (const [patch, reason] of bad) {
    assert.deepEqual(await verify(await sign({ ...good, ...patch })), { ok: false, reason }, reason);
  }
  const other = await webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign']);
  assert.deepEqual(await verify(await sign(good, undefined, other.privateKey)), { ok: false, reason: 'bad signature' });
  assert.deepEqual(await verify(await sign(good, { alg: 'HS256', kid: 'k1' })), { ok: false, reason: 'unsupported algorithm' });
  assert.deepEqual(await verify(await sign(good, { alg: 'RS256', kid: 'nope' })), { ok: false, reason: 'unknown signing key' });
  const forged = (await sign(good)).split('.');
  forged[1] = b64url(JSON.stringify({ ...good, repository_id: '999' }));
  assert.deepEqual(await verify(forged.join('.')), { ok: false, reason: 'bad signature' }, 'claims are covered by the signature');
}

async function headerChecks(m) {
  const spec = { format: 'craftly-task/1', task_id: 'ct-demo-1', kind: 'bugfix', runtime: { python: '3.12' }, statement_language: 'en', provenance: { origin: 'original', source_ref: 'r12:x/y' } };
  const good = zipStore({ 'task.json': JSON.stringify(spec), 'repo/a.py': 'x = 1\n', 'solution/patch.diff': '--- a/a.py\n' });
  assert.deepEqual(await m.readTaskHeader(good), { task_id: 'ct-demo-1', kind: 'bugfix', runtime_python: '3.12', statement_language: 'en', origin: 'original', source_ref: 'r12:x/y' });
  const err = async (entries) => (await m.readTaskHeader(zipStore(entries))).error;
  assert.match(await err({ 'repo/a.py': 'x' }), /task\.json is missing/);
  assert.match(await err({ 'task.json': JSON.stringify({ ...spec, format: 'r12.1-zip/1' }), 'solution/patch.diff': '' }), /format must be/);
  assert.match(await err({ 'task.json': JSON.stringify({ ...spec, task_id: 'Bad' }), 'solution/patch.diff': '' }), /task_id/);
  assert.match(await err({ 'task.json': JSON.stringify(spec) }), /patch\.diff is missing/);
  assert.match((await m.readTaskHeader(new Uint8Array([1, 2, 3]))).error, /not a readable package ZIP/);
  assert.deepEqual(m.TASK_RUNNER_ACTIONS, ['task_queue_claim', 'task_queue_report', 'task_custody_sweep']);
  assert.ok(m.TASK_RUNNER_ACTIONS.every((a) => m.TASK_ACTIONS.includes(a)));
}

export async function runTaskChecks(tempRoot) {
  globalThis.Deno ??= { env: { get: () => undefined } };
  await oidcChecks(await bundle(tempRoot, 'supabase/functions/corpus-upload/github_oidc.ts', 'github_oidc.mjs'));
  await headerChecks(await bundle(tempRoot, 'supabase/functions/corpus-upload/coding_task_routes.ts', 'coding_task_routes.mjs'));

  // Packages (hidden tests included) can never be opened through archive download links.
  const links = await bundle(tempRoot, 'supabase/functions/corpus-upload/archive_links_handler.ts', 'archive_links.mjs');
  const admin = { userId: '00000000-0000-0000-0000-000000000000', isAdmin: true };
  assert.equal(links.canOpenArchive(admin, `tasks/ct-demo-1/${'a'.repeat(64)}.zip`), false);
  assert.equal(links.canOpenArchive(admin, `${admin.userId}/x.zip`), true);

  // Router: OIDC runner branch sits before user auth and only covers queue actions.
  const index = read('supabase/functions/corpus-upload/index.ts');
  const oidcAt = index.indexOf('looksLikeGithubOidc(bearer)');
  assert.ok(oidcAt > 0 && oidcAt < index.indexOf('const caller = await authenticateCaller(req, supabaseAdmin);'));
  assert.match(index, /TASK_RUNNER_ACTIONS\.includes\(scheduledAction\) && looksLikeGithubOidc\(bearer\)/);
  assert.match(index, /if \(!oidc\.ok\) return jsonResponse\(\{ code: 'runner_unauthorized'/);
  assert.match(index, /if \(TASK_ACTIONS\.includes\(action\)\) \{\n\s+return await handleTaskRoute\(ctx\);/);
  const routes = read('supabase/functions/corpus-upload/coding_task_routes.ts');
  assert.match(routes, /if \(!\(await r2Delete\(String\(row\.package_key\)\)\)\) return jsonResponse\(\{ code: 'storage_delete_failed' \}, 502\);/, 'task_delete removes the package before the row');
  assert.match(routes, /if \(!caller\.isAdmin\) return jsonResponse\(\{ error: 'Forbidden: coding-task actions require admin role\.' \}, 403\);/);

  // Workflow: OIDC only, no stored secrets, sandbox enabled, path matches the pinned workflow_ref.
  const wf = read('.github/workflows/task-validate.yml');
  assert.match(read('supabase/functions/corpus-upload/github_oidc.ts'), /TASK_RUNNER_WORKFLOW = '\.github\/workflows\/task-validate\.yml'/);
  assert.match(wf, /permissions:\n\s+contents: read\n\s+id-token: write/);
  assert.doesNotMatch(wf, /secrets\./, 'the task runner uses no stored secrets');
  assert.doesNotMatch(wf, /pull_request/, 'never runs on pull requests');
  assert.match(wf, /sudo sysctl -w kernel\.apparmor_restrict_unprivileged_userns=0/);
  assert.match(wf, /python -I static-suite\/task_runner\.py\n\s+--endpoint https:\/\/vtvxsofkpbtreuzprfxg\.supabase\.co\/functions\/v1\/corpus-upload/);

  // SQL: service-role only, token-checked reports, duplicate fingerprints refused.
  const sql = read('supabase/migrations/20261218011000_coding_tasks.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql carries the coding_tasks migration verbatim');
  for (const t of ['coding_tasks', 'coding_task_validations']) {
    assert.match(sql, new RegExp(`ALTER TABLE public\\.${t} ENABLE ROW LEVEL SECURITY;\\nREVOKE ALL ON TABLE public\\.${t} FROM PUBLIC, anon, authenticated;`));
  }
  for (const fn of ['register_coding_task', 'claim_coding_task_validations', 'record_coding_task_validation', 'get_coding_task_summary']) {
    assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon, authenticated;`), fn);
    assert.match(sql, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO service_role;`), fn);
  }
  assert.match(sql, /v_row\.claim_token IS DISTINCT FROM p_claim_token THEN\n\s+RETURN jsonb_build_object\('ok', false, 'code', 'stale_claim'\);/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS uq_coding_tasks_accepted_fingerprint\n\s+ON public\.coding_tasks \(fingerprint\) WHERE status = 'accepted';/);
  assert.match(sql, /c WHERE c->>'status' = 'fail'\)\n\s+\) THEN\n\s+v_outcome := 'rejected';/, 'an accepted report with a failed check is rejected');
}
