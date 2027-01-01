/**
 * Checks for upload-only contributor CLI keys (cli_api_keys.scope = 'upload'):
 * the allowed actions, the router gate, key auth, and that corpus-api and
 * corpus-cli refuse them. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

export async function runUploadScopeChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'upload_scope.mjs');
  await build({ entryPoints: [path.resolve('supabase/functions/corpus-upload/upload_scope.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'silent' });
  const m = await import(pathToFileURL(outfile).href);

  // Only uploads, and only as POST.
  // Plus the caller's own reports: failed uploads, CLI bugs, and their own bug list.
  for (const a of ['', 'cli_prepare_signed_upload', 'cli_commit_signed_upload', 'task_upload', 'upload_diagnostics_report', 'cli_bug_report', 'cli_bug_reports_mine', 'case_hashes', 'intake_hashes']) {
    assert.equal(m.isUploadOnlyAction('POST', a), true, a);
    assert.equal(m.isUploadOnlyAction('GET', a), false, `GET ${a}`);
  }
  for (const a of ['task_mine', 'task_status', 'cli_keys', 'cli_keys_create', 'contributors', 'leaderboard', 'archive_links',
    'upload_diagnostics', 'upload_diagnostics_update', 'cli_bug_reports', 'cli_bug_report_update', 'delete', 'trash', 'training_status', 'r2_health', 'audit_reference', 'generation_plan']) {
    assert.equal(m.isUploadOnlyAction('POST', a), false, a);
  }

  // Case hashes for the batch gate: hashes only, paged by the indexed hkey, service role only.
  const hashRoute = read('supabase/functions/corpus-upload/case_hashes_route.ts');
  assert.match(hashRoute, /rpc\('export_case_hashes'/);
  assert.match(read('supabase/functions/corpus-upload/index.ts'), /action === 'case_hashes'\) return await handleCaseHashes\(ctx\)/);
  const hashSql = read('supabase/migrations/20261220050000_case_hash_export.sql');
  assert.match(hashSql, /revoke all on function public\.export_case_hashes\(bigint, integer\) from public, anon, authenticated/);
  assert.match(hashSql, /order by hkey/);
  assert.ok(read('supabase/schema.sql').includes('public.export_case_hashes(p_after bigint default null'), 'schema.sql carries export_case_hashes');
  const hashOut = path.join(tempRoot, 'case_hashes.mjs');
  await build({ entryPoints: [path.resolve('scripts/lib/cli-case-hashes.mjs')], bundle: true, format: 'esm', platform: 'node', outfile: hashOut, logLevel: 'silent' });
  const hashCli = await import(pathToFileURL(hashOut).href);
  const pages = [{ hashes: ['b'.repeat(64), 'a'.repeat(64)], next_after: '17' }, { hashes: ['a'.repeat(64), 'c'.repeat(64)], next_after: null }];
  const bodies = [];
  const hashFile = path.join(tempRoot, 'prior-hashes.txt');
  const got = await hashCli.downloadCaseHashes({
    apiUrl: 'https://x.supabase.co/functions/v1/corpus-api', apiKey: 'k', outFile: hashFile,
    fetchImpl: async (url, init) => { assert.match(url, /action=case_hashes/); bodies.push(JSON.parse(init.body)); return new Response(JSON.stringify(pages[bodies.length - 1]), { status: 200 }); },
  });
  assert.equal(got.hashes, 3);
  assert.deepEqual(bodies, [{}, { after: '17' }]);
  assert.equal(fs.readFileSync(hashFile, 'utf8'), `${'a'.repeat(64)}\n${'b'.repeat(64)}\n${'c'.repeat(64)}\n`);

  // Router: the gate runs right after the context is built, before any action branch.
  const index = read('supabase/functions/corpus-upload/index.ts');
  const ctxAt = index.indexOf('const ctx: RouteContext = {');
  const gateAt = index.indexOf('if (caller.uploadOnly && !isUploadOnlyAction(req.method, action)) {');
  const firstAction = index.indexOf("action ===", ctxAt);
  assert.ok(ctxAt > 0 && gateAt > ctxAt && gateAt < firstAction, 'upload-only gate precedes every action');
  assert.match(index, /return jsonResponse\(UPLOAD_ONLY_FORBIDDEN, 403\);/);
  assert.ok(gateAt < index.indexOf('if (TASK_ACTIONS.includes(action))'));

  // Auth: an upload key is never an admin; an admin key still needs an admin owner.
  const auth = read('supabase/functions/corpus-upload/caller_auth.ts');
  assert.match(auth, /\.select\('id, created_by, is_active, expires_at, scope, last_used_at'\)/);
  assert.match(auth, /const uploadOnly = keyRow\.scope === 'upload';\n\s+if \(uploadOnly \? !profile : !isProfileAdminOrCeo\(profile\)\) \{/);
  assert.match(auth, /return \{ userId: keyRow\.created_by, isAdmin: !uploadOnly, authMethod: 'cli_key', uploadOnly \};/);
  assert.match(auth, /return \{ userId: authData\.user\.id, isAdmin: isProfileAdminOrCeo\(profile\), authMethod: 'jwt', uploadOnly: false \};/);

  // corpus-api and corpus-cli refuse upload keys before routing.
  for (const fn of ['corpus-api', 'corpus-cli']) {
    const src = read(`supabase/functions/${fn}/index.ts`);
    assert.match(src, /\.select\('id, name, created_by, is_active, expires_at, scope, last_used_at'\)/, fn);
    const reject = src.indexOf("if ((keyRecord.scope ?? 'admin') !== 'admin') {");
    const routing = src.indexOf("searchParams.get('action')", src.indexOf('const keyHash = await sha256Hex(token);'));
    assert.ok(reject > 0 && reject < routing, `${fn} rejects upload keys before reading the action`);
  }

  // Signed uploads accept upload keys; key management needs a website session, not a key.
  const signed = read('supabase/functions/corpus-upload/signed_cli_upload.ts');
  assert.equal(signed.split('if (!caller.isAdmin && !caller.uploadOnly) {').length - 1, 2);
  const cliRoutes = read('supabase/functions/corpus-upload/cli_routes.ts');
  assert.equal(cliRoutes.split("if (caller.authMethod !== 'jwt') {").length - 1, 2);
  assert.match(cliRoutes, /scope: bodyParams\.scope,/);
  assert.match(read('supabase/functions/corpus-upload/directory_routes.ts'), /if \(caller\.authMethod !== 'jwt'\) \{/);

  // Contributor task uploads: daily cap, own task ids only, no foreign ids leaked.
  const tasks = read('supabase/functions/corpus-upload/coding_task_routes.ts');
  assert.match(tasks, /export const TASK_DAILY_LIMIT = 300;/);
  assert.match(tasks, /if \(Number\(today\) >= TASK_DAILY_LIMIT\) \{/);
  assert.match(tasks, /if \(existing && existing\.uploaded_by !== userId\) \{/);
  assert.match(tasks, /if \(caller\.authMethod !== 'jwt'\) return jsonResponse\(\{ error: 'Forbidden: open My coding tasks on the website\.' \}, 403\);/);

  // SQL: scope column with a check, upload helpers service-only.
  const sql = read('supabase/migrations/20261218012000_contributor_upload_keys.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()));
  assert.match(sql, /CHECK \(scope IN \('admin', 'upload'\)\)/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'admin';/);
  for (const fn of ['coding_task_uploads_today', 'get_my_coding_tasks']) {
    assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon, authenticated;`));
  }
}
