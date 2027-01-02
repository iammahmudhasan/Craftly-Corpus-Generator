/** A code again before big actions (docs/decisions/0074); the database part is scripts/local-staging/fresh-code.sql. Run from verify-corpus-sync. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');
const bundle = async (entry, outfile) => {
  await build({ entryPoints: [path.resolve(entry)], outfile, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
};
const tokenOf = (session) => `x.${Buffer.from(JSON.stringify({ sub: 'u1', session_id: session, aal: 'aal2' })).toString('base64url')}.x`;

async function websiteChecks(tempRoot) {
  const { repeatWhenConfirmed, onConfirmNeeded } = await bundle('src/lib/confirmIdentity.ts', path.join(tempRoot, 'confirmIdentity.mjs'));
  let fresh = false;
  const sent = [];
  const server = async (input, init) => {
    sent.push([input instanceof Request ? await input.text() : String(input), init?.body ?? null, new Headers(init?.headers).get('authorization')]);
    return fresh ? new Response('done') : new Response(JSON.stringify({ error: 'Confirm that it is you first.' }), { status: 428 });
  };
  const send = repeatWhenConfirmed(server);
  const call = (n) => send(`https://x/${n}`, { method: 'POST', body: `b${n}`, headers: { Authorization: 'Bearer old' } });

  assert.equal((await call(0)).status, 428, 'with nobody to ask, the refusal goes back');
  let asked = 0;
  let answer = () => undefined;
  const stop = onConfirmNeeded(() => (asked++, new Promise((resolve) => (answer = resolve))));
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

  sent.length = 0;
  let waiting = Promise.all([call(1), call(2)]);
  await settle();
  assert.equal(asked, 1, 'two requests at once ask once');
  fresh = true;
  answer('new');
  assert.deepEqual(await Promise.all((await waiting).map((r) => r.text())), ['done', 'done']);
  assert.deepEqual(sent.slice(2).sort(), [['https://x/1', 'b1', 'Bearer new'], ['https://x/2', 'b2', 'Bearer new']], 'the same request again, with the renewed token');

  fresh = false;
  sent.length = 0;
  waiting = call(3);
  await settle();
  answer(null);
  const refused = await waiting;
  assert.equal(refused.status, 428);
  assert.match((await refused.json()).error, /Confirm that it is you/, 'somebody who gives up reads why nothing happened');
  assert.equal(sent.length, 1, 'and nothing is sent again');

  waiting = send(new Request('https://x/4', { method: 'POST', body: 'b4' }));
  await settle();
  fresh = true;
  answer('new');
  assert.equal(await (await waiting).text(), 'done', 'a request object can be sent twice');

  // Supabase Auth would wait for itself: a page asks before it calls it (docs/decisions/0082).
  fresh = false;
  const before = asked;
  for (const url of ['https://x/auth/v1/factors/1/verify', new URL('https://x/auth/v1/factors/1'), new Request('https://x/auth/v1/factors/1', { method: 'POST', body: 'b' })]) assert.equal((await send(url, url instanceof Request ? undefined : { method: 'POST', body: 'b' })).status, 428);
  assert.equal(asked, before, 'no question in the middle of a call to Supabase Auth');
  stop();

  // Every way the website talks to a server goes through it.
  assert.match(read('src/lib/supabase.ts'), /fetch: repeatWhenConfirmed\(/);
  assert.match(read('src/lib/askServer.ts'), /const confirmedFetch = repeatWhenConfirmed\(limitedFetch\);/);
  assert.match(read('src/lib/networkRetry.ts'), /repeatWhenConfirmed\(\(_url, again\) => fetchWithAttempts\(/);
  assert.match(read('src/App.tsx'), /<ConfirmHost \/>/);
}

async function edgeChecks(tempRoot) {
  const { freshCodeGate } = await bundle('supabase/functions/corpus-upload/fresh_code_gate.ts', path.join(tempRoot, 'fresh_code_gate.mjs'));
  let verdict = 'confirm_needed';
  const asked = [];
  const supabaseAdmin = { rpc: async (name, args) => (asked.push([name, args]), { data: verdict, error: null }) };
  const gate = (action, { isAdmin = false, authMethod = 'jwt', method = 'POST' } = {}) =>
    freshCodeGate({ req: new Request('https://x/f', { method, headers: { Authorization: `Bearer ${tokenOf('s1')}` } }), action, caller: { authMethod, isAdmin, userId: 'u1' }, supabaseAdmin });

  const no = await gate('cli_keys_create');
  assert.equal(no.status, 428);
  assert.deepEqual(await no.json(), { code: 'confirm_needed', error: 'Confirm that it is you first.' });
  assert.deepEqual(asked, [['fresh_code_refusal', { p_user: 'u1', p_session: 's1' }]], 'it asks about this session, not about the account');
  assert.equal((await gate('cli_keys_copy')).status, 428);
  for (const action of ['delete', 'task_delete', 'audit_reference_delete', 'discard_staged_uploads', 'cleanup_orphaned_storage']) {
    assert.equal((await gate(action, { isAdmin: true })).status, 428, action);
    assert.equal(await gate(action), null, `${action}: who may not do it hears that, not a question`);
  }
  assert.equal(await gate('cli_keys_create', { authMethod: 'cli_key' }), null, 'an API key has no second step');
  for (const action of ['status', 'list', 'upload', 'task_upload', 'cli_keys']) assert.equal(await gate(action, { isAdmin: true }), null, `${action} needs no code`);
  verdict = 'sign_in_again';
  const again = await gate('cli_keys_create');
  assert.equal(again.status, 403);
  assert.match((await again.json()).error, /set up today/);
  verdict = null;
  assert.equal(await gate('cli_keys_create'), null);
  const broken = { rpc: async () => ({ data: null, error: { message: 'down' } }) };
  await assert.rejects(freshCodeGate({ req: new Request('https://x/f'), action: 'cli_keys_create', caller: { authMethod: 'jwt', userId: 'u1' }, supabaseAdmin: broken }), /fresh_code_refusal/, 'closed when it cannot be asked');

  const router = read('supabase/functions/corpus-upload/index.ts');
  assert.ok(router.indexOf('await freshCodeGate(ctx)') > 0 && router.indexOf('await freshCodeGate(ctx)') < router.indexOf('handleTaskRoute(ctx)'), 'before any action runs');
  const verify = read('supabase/functions/account-verify/index.ts');
  const line = verify.indexOf("['recovery_create', 'passkey_add_options', 'passkey_remove'].includes(action)) await requireFreshCode(c)");
  assert.ok(line > 0 && line < verify.indexOf("if (action === 'recovery_create')"), 'a new way into the account needs a code');
}

export async function runFreshCodeChecks(tempRoot) {
  await websiteChecks(tempRoot);
  await edgeChecks(tempRoot);
  const sql = read('supabase/migrations/20270101110000_code_before_big_actions.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql holds the migration');
  for (const on of ['INSERT OR UPDATE OR DELETE ON public.org_members', 'INSERT ON public.cli_api_keys', 'DELETE ON public.corpus_uploads', 'DELETE ON public.audit_reference_archives']) assert.ok(sql.includes(`BEFORE ${on}`), on);
  const later = read('supabase/migrations/20270102090000_only_what_the_page_writes.sql');
  assert.match(later, /CREATE TRIGGER trg_cli_api_keys_fresh_code\s+BEFORE INSERT OR UPDATE OF key_hash, scope, created_by, created_at, expires_at ON public\.cli_api_keys/, 'an old key cannot be made into a new one');
  const minutes = Number(sql.match(/interval '(\d+) minutes'/)[1]);
  assert.ok(read('src/features/mfa/components/ConfirmDialog.tsx').includes(`counts for ${minutes} minutes`), 'the page says what the server does');
  assert.match(read('.github/workflows/ci.yml'), /scripts\/local-staging\/fresh-code\.sql/);

  // The authenticator itself (docs/decisions/0082): the page asks before the QR code and before the first code of it.
  assert.ok(read('supabase/schema.sql').includes(read('supabase/migrations/20270103110000_guard_authenticators.sql').trim()), 'schema.sql holds the migration');
  const setup = read('src/features/mfa/mfa.controller.ts');
  assert.match(setup, /await askBeforeNewAuthenticator\(\);\n\s+setEnrollment\(await startTotpEnrollment\(\)\)/);
  assert.match(setup, /\}, \{ before: askBeforeNewAuthenticator, renew: \(\) => start\(\) \}\);/);
  assert.match(read('src/features/mfa/mfa.service.ts'), /ownFactorId = async \(\): Promise<string \| null> => \(await loadMfaStatus\(\)\)\.factorId/, 'the app of today, also after it was replaced on another device');
  const { isSetupGone } = await bundle('src/features/mfa/mfa.model.ts', path.join(tempRoot, 'mfa_model_fresh.mjs'));
  assert.ok(isSetupGone({ code: 'mfa_factor_not_found' }) && !isSetupGone(null) && !isSetupGone(new Error('x')));
  for (const name of ['guard_removal BEFORE DELETE', 'guard_new BEFORE UPDATE OF status']) assert.ok(read('supabase/schema.sql').includes(`CREATE TRIGGER trg_mfa_factors_${name} ON auth.mfa_factors`), name);
  console.log('PASS: A code again before big actions (ADR 0074)');
}
