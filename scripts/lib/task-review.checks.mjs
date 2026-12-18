/**
 * Checks for the admin review of coding tasks: the edge handler
 * (coding_task_review_routes.ts), the review SQL and the website model.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

async function bundle(tempRoot, entry, name) {
  const outfile = path.join(tempRoot, name);
  await build({ entryPoints: [path.resolve(entry)], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}

function mockDb(result) {
  const calls = [];
  return { calls, rpc: async (fn, args) => { calls.push({ fn, args }); return { data: result, error: null }; } };
}

export async function runTaskReviewChecks(tempRoot) {
  const m = await bundle(tempRoot, 'supabase/functions/corpus-upload/coding_task_review_routes.ts', 'task_review_routes.mjs');
  const U = 'https://x/functions/v1/corpus-upload';

  // Package files are grouped by section; task.json becomes the spec; caps are applied.
  assert.deepEqual(m.sectionOf('tests/hidden/pkg/test_a.py'), { section: 'hidden', path: 'pkg/test_a.py' });
  assert.deepEqual(m.sectionOf('solution/patch.diff'), { section: 'solution', path: 'patch.diff' });
  const enc = (s) => new TextEncoder().encode(s);
  const big = 'x'.repeat(m.MAX_FILE_CHARS + 5);
  const { spec, files } = m.packageFiles(new Map([
    ['trajectory.jsonl', enc('{}')], ['solution/patch.diff', enc('--- a/x')], ['tests/hidden/t.py', enc('h')],
    ['repo/b.py', enc(big)], ['repo/a.py', enc('a')], ['task.json', enc('{"statement":"s"}')], ['repo/', enc('')],
  ]));
  assert.equal(spec.statement, 's');
  assert.deepEqual(files.map((f) => `${f.section}:${f.path}`), ['repo:a.py', 'repo:b.py', 'hidden:t.py', 'solution:patch.diff', 'other:trajectory.jsonl']);
  assert.equal(files[1].truncated, true);
  assert.equal(files[1].text.length, m.MAX_FILE_CHARS);

  // List: unknown filters are dropped, limit is clamped.
  let db = mockDb({ totals: {}, tasks: [] });
  let res = await m.handleTaskReviewRoute(new Request(`${U}?action=task_admin_list&status=evil&review=queue&limit=9999&q=ab`), 'task_admin_list', 'u1', db);
  assert.equal(res.status, 200);
  assert.deepEqual(db.calls[0], { fn: 'get_coding_task_admin_list', args: { p_status: null, p_review: 'queue', p_search: 'ab', p_limit: 500 } });

  // Review: input validation, checklist filtering, reviewer from the session, SQL codes mapped.
  const post = (body) => new Request(`${U}?action=task_review`, { method: 'POST', body: JSON.stringify(body) });
  db = mockDb({ ok: true });
  res = await m.handleTaskReviewRoute(post({ task_id: 'ct-a-0001', verdict: 'maybe' }), 'task_review', 'u1', db);
  assert.equal(res.status, 400);
  assert.equal(db.calls.length, 0);
  res = await m.handleTaskReviewRoute(post({ task_id: 'ct-a-0001', verdict: 'approved', checklist: { statement_clear: true, evil: true, not_trivial: 'yes' }, reviewer: 'u2' }), 'task_review', 'u1', db);
  assert.equal(res.status, 200);
  assert.deepEqual(db.calls[0].args, { p_task_id: 'ct-a-0001', p_reviewer: 'u1', p_verdict: 'approved', p_checklist: { statement_clear: true }, p_note: null });
  for (const [code, status] of [['own_task', 403], ['not_found', 404], ['note_required', 409]]) {
    res = await m.handleTaskReviewRoute(post({ task_id: 'ct-a-0001', verdict: 'rejected' }), 'task_review', 'u1', mockDb({ ok: false, code }));
    assert.equal(res.status, status, code);
  }
  res = await m.handleTaskReviewRoute(new Request(`${U}?action=task_package&task_id=BAD`), 'task_package', 'u1', mockDb(null));
  assert.equal(res.status, 400);

  // Router: review actions are admin-only and closed to upload-only keys.
  const routes = read('supabase/functions/corpus-upload/coding_task_routes.ts');
  const adminGate = routes.indexOf("if (!caller.isAdmin) return jsonResponse({ error: 'Forbidden: coding-task actions require admin role.' }, 403);");
  assert.ok(adminGate > 0 && routes.indexOf('if (TASK_REVIEW_ACTIONS.includes(action))') > adminGate);
  for (const a of m.TASK_REVIEW_ACTIONS) assert.ok(routes.includes(`'${a}'`), a);
  const scope = await bundle(tempRoot, 'supabase/functions/corpus-upload/upload_scope.ts', 'upload_scope_review.mjs');
  for (const a of m.TASK_REVIEW_ACTIONS) assert.equal(scope.isUploadOnlyAction('POST', a) || scope.isUploadOnlyAction('GET', a), false, a);

  // SQL: in schema.sql verbatim, service-only, own-task rule, reset on a new package.
  const sql = read('supabase/migrations/20261218013000_coding_task_review.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()));
  assert.match(sql, /IF v_row\.uploaded_by = p_reviewer AND COALESCE\(v_row\.source_ref, ''\) NOT LIKE 'r12:%' THEN/);
  assert.match(sql, /IF v_row\.status <> 'rejected' AND v_row\.review_status <> 'needs_fix' THEN/);
  assert.match(sql, /BEFORE UPDATE OF package_sha256 ON public\.coding_tasks/);
  assert.match(sql, /REVOKE ALL ON TABLE public\.coding_task_reviews FROM PUBLIC, anon, authenticated;/);
  for (const fn of ['record_coding_task_review', 'get_coding_task_admin_list', 'get_coding_task_admin_detail']) {
    assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon, authenticated;`), fn);
  }

  // Website: checklist keys match the server's, the model mirrors the SQL rules.
  const constants = await bundle(tempRoot, 'src/features/tasks/tasksAdmin.constants.ts', 'tasks_admin_constants.mjs');
  assert.deepEqual(constants.REVIEW_CHECKLIST.map((c) => c.key).sort(), [...m.CHECKLIST_KEYS].sort());
  const model = await bundle(tempRoot, 'src/features/tasks/tasksAdmin.model.ts', 'tasks_admin_model.mjs');
  const yes = Object.fromEntries(m.CHECKLIST_KEYS.map((k) => [k, true]));
  assert.equal(model.suggestedVerdict(yes), 'approved');
  assert.equal(model.suggestedVerdict({ ...yes, not_trivial: false }), 'needs_fix');
  assert.equal(model.suggestedVerdict({ statement_clear: true }), null);
  assert.equal(model.reviewProblem('approved', ''), null);
  assert.ok(model.reviewProblem('needs_fix', 'short'));
  assert.equal(model.reviewProblem('rejected', 'Copied from the visible test.'), null);
  assert.match(read('src/features/review/components/ReviewSection.tsx'), /\{tab === 'tasks' && <CodingTasksAdminPanel refreshKey=\{refreshKey\} \/>\}/);
}
