/**
 * Every failed upload must reach upload diagnostics: the corpus-upload catch-all
 * records error responses no route recorded (once per request), revoked or
 * expired CLI keys are recorded under their owner, upload-only keys may send
 * the CLI's own failure reports, and the CLI reports only what the server never
 * saw (it reads the x-craftly-diagnostic header). Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

function fakeAdmin() {
  const rows = [];
  return {
    rows,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { full_name: 'Tester', email: null } }) }) }) }),
    rpc: async (name, args) => {
      assert.equal(name, 'upsert_upload_diagnostic');
      rows.push(args);
      return { data: { id: rows.length }, error: null };
    },
  };
}

const post = (action, headers = {}) =>
  new Request(`https://x.test/functions/v1/corpus-upload${action ? `?action=${action}` : ''}`, { method: 'POST', headers });
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export async function runUploadFailureNetChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'upload-failure-net.mjs');
  await build({ entryPoints: [path.resolve('supabase/functions/corpus-upload/upload_failure_net.ts')], outfile, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  const net = await import(pathToFileURL(outfile).href);
  const caller = () => ({ userId: 'u1', isAdmin: false, authMethod: 'cli_key' });

  // An unrecorded rule rejection on a direct API upload: recorded once, as content, and marked.
  let admin = fakeAdmin();
  const c1 = caller();
  const req = post('', { 'X-Original-Filename': 'corpus_0001.zip', 'Content-Length': '2048' });
  let res = await net.recordUnreportedUploadFailure(admin, c1, req, '', json(413, { code: 'too_large', error: 'Archive is over the limit.' }));
  assert.equal(res.status, 413);
  assert.equal(res.headers.get(net.RECORDED_HEADER), 'recorded');
  assert.equal(admin.rows.length, 1);
  assert.equal(admin.rows[0].p_source, 'cli');
  assert.equal(admin.rows[0].p_error_code, 'too_large');
  assert.equal(admin.rows[0].p_file_name, 'corpus_0001.zip');
  assert.equal(admin.rows[0].p_diagnostics.kind, 'content');
  assert.match(admin.rows[0].p_error_message, /over the limit/);
  assert.equal((await res.json()).code, 'too_large', 'the body reaches the client unchanged');

  // The same request again (a route already recorded it): no second row, still marked.
  res = await net.recordUnreportedUploadFailure(admin, c1, req, '', json(400, { error: 'again' }));
  assert.equal(admin.rows.length, 1);
  assert.equal(res.headers.get(net.RECORDED_HEADER), 'recorded');

  // Successes and non-upload actions are left alone.
  admin = fakeAdmin();
  res = await net.recordUnreportedUploadFailure(admin, caller(), post(''), '', json(200, { ok: true }));
  assert.equal(res.headers.get(net.RECORDED_HEADER), null);
  await net.recordUnreportedUploadFailure(admin, caller(), post('leaderboard'), 'leaderboard', json(500, { error: 'x' }));
  assert.equal(admin.rows.length, 0);

  // Server failures, key scope refusals and the signed commit are system problems with their stage.
  await net.recordUnreportedUploadFailure(admin, caller(), post('cli_commit_signed_upload'), 'cli_commit_signed_upload', json(503, { error: 'db down' }));
  await net.recordUnreportedUploadFailure(admin, caller(), post('task_upload'), 'task_upload', json(403, { code: 'upload_only_key', error: 'no' }));
  await net.recordUnreportedUploadFailure(admin, caller(), post('task_upload'), 'task_upload', new Response('not json', { status: 429 }));
  assert.deepEqual(admin.rows.map((r) => [r.p_stage, r.p_diagnostics.kind, r.p_error_code]), [
    ['db_commit', 'system', 'http_503'],
    ['preflight', 'system', 'upload_only_key'],
    ['preflight', 'content', 'http_429'],
  ]);
  assert.match(admin.rows[2].p_error_message, /HTTP 429/);

  // Revoked or expired keys: recorded under the owner, only for uploads.
  admin = fakeAdmin();
  await net.recordRejectedUploadKey(admin, 'owner-9', post(''), '', 'Upload refused: this CLI API key expired on 2026-12-01.');
  await net.recordRejectedUploadKey(admin, 'owner-9', post('leaderboard'), 'leaderboard', 'x');
  assert.equal(admin.rows.length, 1);
  assert.equal(admin.rows[0].p_user_id, 'owner-9');
  assert.equal(admin.rows[0].p_error_code, 'cli_key_rejected');

  const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');
  const index = read('supabase/functions/corpus-upload/index.ts');
  assert.match(index, /recordUnreportedUploadFailure\(state\.admin, state\.caller, req, state\.action, response\)/, 'router must pass every response through the catch-all');
  assert.doesNotMatch(index, /authMethod === 'api_key'/, "callers are 'cli_key', never 'api_key'");
  assert.match(read('supabase/functions/corpus-upload/upload_scope.ts'), /'upload_diagnostics_report'/, 'upload-only keys must be able to report their failures');
  assert.match(read('supabase/functions/corpus-upload/caller_auth.ts'), /onKeyRejected\?\.\(keyRow\.created_by/, 'refused keys must be reported with their owner');
  assert.match(read('supabase/functions/corpus-upload/upload_diagnostics.ts'), /recordedCallers\.add\(caller\)/, 'route captures must mark the request as recorded');

  // CLI: an error the server recorded is not reported again; anything else is.
  const { serverResponseError } = await import(pathToFileURL(path.resolve('scripts/lib/cli-upload.mjs')).href);
  assert.equal(serverResponseError('x', new Response('{}', { status: 400, headers: { 'x-craftly-diagnostic': 'recorded' } })).serverRecorded, true);
  assert.equal(serverResponseError('x', new Response('{"message":"timeout"}', { status: 504 })).serverRecorded, false);
  const { reportCliUploadFailure } = await import(pathToFileURL(path.resolve('scripts/lib/cli-bug-report.mjs')).href);
  let sent = null;
  await reportCliUploadFailure({
    apiUrl: 'https://x.supabase.co', apiKey: 'cfk_test', fileName: 'a.zip', stage: 'preflight', errorMessage: 'Local R12 validator refused the archive', kind: 'content',
    fetchImpl: async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return json(201, { ok: true }); },
  });
  assert.match(sent.url, /action=upload_diagnostics_report/);
  assert.equal(sent.body.diagnostics.kind, 'content');
  assert.equal(sent.body.source, 'cli');

  // CLI bug reports: contributors with upload-only keys file them and read back their own.
  const scope = read('supabase/functions/corpus-upload/upload_scope.ts');
  assert.match(scope, /'cli_bug_report'/, 'upload-only keys must be able to file a CLI bug report');
  assert.match(scope, /'cli_bug_reports_mine'/, 'upload-only keys must be able to list their own bug reports');
  assert.doesNotMatch(scope, /'cli_bug_report_update'|'cli_bug_reports'(?!_)/, 'listing everyone\'s reports and updating them stay admin-only');
  assert.match(index, /action === 'cli_bug_reports_mine'[\s\S]{0,80}handleMyCliBugReports/, 'router must serve cli_bug_reports_mine');
  const bugs = read('supabase/functions/corpus-upload/cli_bug_reports.ts');
  assert.match(bugs, /\.eq\('submitted_by', callerUserId\)/, 'own list must filter by the caller');
  assert.match(bugs, /MAX_BUG_REPORTS_PER_DAY/, 'contributors are capped per day');
  const { listMyCliBugReports } = await import(pathToFileURL(path.resolve('scripts/lib/cli-bug-report.mjs')).href);
  let mineReq = null;
  await listMyCliBugReports({ apiUrl: 'https://x.supabase.co', apiKey: 'cfk_test', limit: 5, fetchImpl: async (url, init) => { mineReq = { url, init }; return json(200, { ok: true, bug_reports: [] }); } });
  assert.match(mineReq.url, /action=cli_bug_reports_mine/);
  assert.equal(mineReq.init.method, 'POST', 'upload-only keys may only POST');
  const guide = read('src/features/cli/cli.constants.ts');
  assert.match(guide, /id: 'bugs',\s*num: '5',\s*title: 'Report a bug'/, 'the contributor guide must show the bug report commands');
  assert.match(guide, /node craftly\.mjs --report-bug --attach-last-error/);
  assert.match(guide, /node craftly\.mjs --my-bugs/);
  const cli = read('scripts/craftly-corpus.mjs');
  assert.match(cli, /--my-bugs/, 'the CLI must offer --my-bugs');
  assert.doesNotMatch(cli, /'Tip: Report this CLI issue with: node scripts\/craftly-corpus\.mjs/, 'the tip must name the script the contributor ran');

  // The single-file CLI has no Python validator: small uploads go to the server, which screens them.
  const upload = read('scripts/lib/cli-upload.mjs');
  assert.match(upload, /!skipValidator && !hasLocalR12Validator\(\)/, 'uploads without static-suite must not fail locally');
  assert.match(upload, /errorCode: 'file_not_found'/, 'a missing file must be reported too');
}
