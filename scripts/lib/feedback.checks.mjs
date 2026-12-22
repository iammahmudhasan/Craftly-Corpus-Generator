// Bug reports and ideas (docs/decisions/0031): the form, what is stored where, and that a fixed report leaves nothing but its name.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

async function load(tempRoot, file, name) {
  const outfile = path.join(tempRoot, `${name}.mjs`);
  await build({ entryPoints: [path.resolve(file)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}

const ID = '11111111-1111-4111-8111-111111111111';

/** Enough of Supabase for the routes, with the triggers of the migration. */
function fakeDb() {
  const db = { rows: [], trash: new Set(), told: [] };
  const from = (table) => {
    // A plain read, until insert, update or delete replaces it.
    let run = () => {
      if (table === 'feedback_trash') return { data: [...db.trash].map((id) => ({ id })), error: null };
      if (table === 'profiles') return { data: { full_name: 'Rafi', department: 'finance', position_title: null } };
      return { data: match(), count: match().length, error: null };
    };
    const filters = [];
    const match = () => db.rows.filter((r) => filters.every((f) => f(r)));
    const discard = (r) => { if (r.in_r2) db.trash.add(r.id); };
    const q = {
      insert: (row) => { const made = { id: ID, admin_note: null, ...row }; db.rows.push(made); run = () => ({ data: made, error: null }); return q; },
      update: (patch) => { run = () => { const hit = match(); hit.forEach((r) => { if (patch.status === 'resolved') { discard(r); Object.assign(r, { description: '', shots: 0, in_r2: false }); } Object.assign(r, patch); }); return { data: hit, error: null }; }; return q; },
      delete: () => { run = () => { if (table === 'feedback_trash') db.trash.clear(); else { const hit = match(); hit.forEach(discard); db.rows = db.rows.filter((r) => !hit.includes(r)); } return { error: null }; }; return q; },
      select: () => q,
      eq: (c, v) => { if (table === 'workspace_feedback') filters.push((r) => r[c] === v); return q; },
      neq: (c, v) => { filters.push((r) => r[c] !== v); return q; },
      gte: () => q, order: () => q, limit: () => q,
      single: async () => run(),
      maybeSingle: async () => { const { data } = run(); return { data: Array.isArray(data) ? data[0] ?? null : data }; },
      then: (ok, no) => Promise.resolve(run()).then(ok, no),
    };
    return q;
  };
  return { db, client: { from, rpc: async (name, args) => { db.told.push([name, args.p_id]); return { error: null }; } } };
}

async function checkRoutes(tempRoot) {
  const env = { R2_ACCOUNT_ID: 'a'.repeat(32), R2_ACCESS_KEY_ID: 'AKID', R2_SECRET_ACCESS_KEY: 'SECRET', R2_BUCKET: 'craftly-corpus-archives' };
  globalThis.Deno = { env: { get: (n) => env[n] } };
  const objects = new Map();
  let refusePut = false;
  let refuseDelete = false;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const key = new URL(String(input)).pathname.split('/').slice(2).join('/');
    if (init.method === 'PUT') { if (refusePut) return new Response('busy', { status: 503 }); objects.set(key, new Uint8Array(init.body)); return new Response(null, { status: 200 }); }
    if (init.method === 'DELETE') { if (refuseDelete) return new Response(null, { status: 503 }); objects.delete(key); return new Response(null, { status: 204 }); }
    return objects.has(key) ? new Response(objects.get(key)) : new Response(null, { status: 404 });
  };
  try {
    const { handleFeedback, REPORT_ANSWERS } = await load(tempRoot, 'supabase/functions/corpus-upload/feedback_routes.ts', 'feedbackRoutes');
    const store = await load(tempRoot, 'supabase/functions/corpus-upload/feedback_store.ts', 'feedbackStore');
    const { FORMS } = await load(tempRoot, 'src/features/feedback/feedback.constants.ts', 'feedbackForms');
    for (const kind of Object.keys(FORMS)) {
      assert.deepEqual(FORMS[kind].questions.map((q) => [q.key, q.required]), REPORT_ANSWERS[kind].map(([key, , required]) => [key, required]), 'the page asks what the server names');
    }

    const { db, client } = fakeDb();
    const member = { userId: 'm', isAdmin: false, authMethod: 'jwt' };
    const ceo = { userId: 'c', isAdmin: true, authMethod: 'jwt' };
    const ask = async (caller, action, body) => {
      const req = new Request('http://x/', { method: 'POST', body: body instanceof FormData ? body : JSON.stringify(body) });
      const res = await handleFeedback({ req, action, caller, supabaseAdmin: client });
      return { status: res.status, body: await res.json() };
    };
    const jpeg = new Uint8Array(400).fill(7);
    jpeg.set([0xff, 0xd8, 0xff]);
    const report = (over = {}, shots = [jpeg]) => {
      const form = new FormData();
      form.set('report', JSON.stringify({ kind: 'bug_report', title: 'Button stays grey', area: 'Work', priority: 'high', answers: { happened: 'Nothing', steps: 'Key cfk_live_abcdef123456 pressed' }, context: { device: 'Phone' }, ...over }));
      shots.forEach((s) => form.append('shot', new File([s], 's.jpg')));
      return form;
    };

    assert.equal((await ask(member, 'feedback_submit', report({ answers: { happened: 'x' } }))).status, 400, 'the steps are required');
    assert.equal((await ask(member, 'feedback_submit', report({ kind: 'constructor' }))).status, 400);
    assert.equal((await ask(member, 'feedback_submit', report({}, [new TextEncoder().encode('<svg onload=1>'.repeat(20))]))).status, 400, 'only pictures');
    assert.equal((await ask(member, 'feedback_submit', report({}, Array(5).fill(jpeg)))).status, 400);
    assert.equal((await ask({ ...ceo, authMethod: 'cli_key' }, 'feedback_submit', report())).status, 403);
    assert.equal(db.rows.length, 0);

    refusePut = true;
    assert.equal((await ask(member, 'feedback_submit', report())).status, 503);
    assert.deepEqual([db.rows.length, db.told.length], [0, 0], 'a report that was not stored leaves no row and tells nobody');
    refusePut = false;

    assert.equal((await ask(member, 'feedback_submit', report())).status, 201);
    assert.deepEqual([...objects.keys()].sort(), [`feedback/${ID}/report.json`, `feedback/${ID}/shot-1.jpg`]);
    assert.deepEqual([db.rows[0].description, db.rows[0].submitter_name, db.told.length], ['', 'Rafi', 1], 'the row holds the name only');

    const opened = await ask(member, 'feedback_open', { id: ID });
    assert.deepEqual(opened.body.report.sections.map((s) => s.label), ['What happens', 'Steps to see it']);
    assert.equal(JSON.stringify(opened.body).includes('abcdef123456'), false, 'keys are removed');
    assert.equal(opened.body.shots.length, 1);
    assert.equal((await ask({ ...member, userId: 'other' }, 'feedback_open', { id: ID })).status, 404);
    assert.equal((await ask(member, 'feedback_decide', { id: ID, status: 'resolved' })).status, 403);

    assert.equal((await ask(ceo, 'feedback_decide', { id: ID, status: 'in_progress' })).status, 200);
    assert.equal(objects.size, 2, 'working on it deletes nothing');
    assert.equal((await ask(member, 'feedback_delete', { id: ID })).status, 409);

    refuseDelete = true;
    assert.equal((await ask(ceo, 'feedback_decide', { id: ID, status: 'resolved', note: 'Done' })).status, 200);
    assert.deepEqual([objects.size, db.trash.size], [2, 1], 'what R2 did not delete stays queued');
    refuseDelete = false;
    assert.deepEqual(await store.emptyFeedbackTrash(client), { deleted: 1, left: 0 });
    assert.deepEqual([objects.size, db.trash.size, db.rows[0].title, db.rows[0].shots], [0, 0, 'Button stays grey', 0], 'only the name is left');
    assert.equal((await ask(ceo, 'feedback_decide', { id: ID, status: 'open' })).status, 409, 'nothing to go back to');
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.Deno;
  }
}

export async function runFeedbackChecks(tempRoot) {
  const model = await load(tempRoot, 'src/features/feedback/feedback.model.ts', 'feedbackModel');
  const draft = { ...model.emptyDraft('feature_request'), title: 'Dark theme' };
  assert.match(model.draftProblem(draft), /where/);
  assert.match(model.draftProblem({ ...draft, area: 'Home', answers: { wanted: 'x', why: '  ' } }), /Which problem/);
  assert.equal(model.draftProblem({ ...draft, area: 'Home', answers: { wanted: 'x', why: 'y' } }), null);

  const row = (id, status, priority, created_at, kind = 'bug_report') => ({ id, status, priority, created_at, reviewed_at: null, kind, title: id, area: 'Work' });
  assert.deepEqual(
    model.inboxOrder([row('fixed', 'resolved', 'high', '9'), row('small', 'open', 'low', '1'), row('late', 'open', 'high', '3'), row('early', 'in_review', 'high', '2')]).map((r) => r.id),
    ['early', 'late', 'small', 'fixed']
  );
  assert.equal(model.stageLabel({ status: 'planned', kind: 'feature_request' }), 'Being built');
  const text = model.taskText(row('Broken', 'open', 'high', '2026-12-22T10:00:00Z'), { report: { sections: [{ label: 'What happens', text: 'Nothing' }], context: [] }, shots: ['https://r2/1'] });
  assert.match(text, /^# Bug: Broken\n\nReport: Broken\nWhere: Work\n[\s\S]*## What happens\nNothing\n\n## Screenshots[\s\S]*https:\/\/r2\/1$/);

  await checkRoutes(tempRoot);

  const sql = fs.readFileSync(path.resolve('supabase/migrations/20261223010000_feedback_reports.sql'), 'utf8');
  assert.equal(fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8').includes(sql.trim()), true, 'schema.sql must contain the feedback_reports migration verbatim');
  assert.match(sql, /IF cardinality\(v_to\) > 0 THEN/, 'nobody to tell must not mean everybody');
  assert.equal(/ON public\.workspace_feedback FOR (INSERT|UPDATE|DELETE)/.test(sql), false, 'the table changes only through corpus-upload');
  assert.match(sql, /REVOKE ALL ON public\.feedback_trash FROM PUBLIC, anon, authenticated/);
}
