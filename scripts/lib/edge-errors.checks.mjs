/**
 * Checks for edge 5xx recording (supabase/functions/_shared/edge_errors.ts),
 * its wiring into every function, and the watchdog's edge_errors SQL check.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

export async function runEdgeErrorChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'edge_errors.mjs');
  await build({ entryPoints: [path.resolve('supabase/functions/_shared/edge_errors.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'silent' });
  const m = await import(pathToFileURL(outfile).href);

  const events = [];
  const record = async (e) => { events.push(e); };
  const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const req = (method = 'POST', q = '?action=reconcile') => new Request(`https://x.test/functions/v1/corpus-upload${q}`, { method });

  // Successful and client-error responses pass through untouched and unrecorded.
  const ok = await m.withEdgeErrorLog('corpus-upload', async () => json({ ok: true }, 200), record)(req());
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true });
  const notFound = await m.withEdgeErrorLog('corpus-upload', async () => json({ error: 'no' }, 404), record)(req());
  assert.equal(notFound.status, 404);
  assert.equal(events.length, 0, '2xx and 4xx are not recorded');

  // A 5xx is recorded with its code and message, and the caller still reads the same body.
  const fail = await m.withEdgeErrorLog('corpus-upload', async () => json({ code: 'commit_outcome_unknown', error: 'retry' }, 503), record)(req());
  assert.equal(fail.status, 503);
  assert.deepEqual(await fail.json(), { code: 'commit_outcome_unknown', error: 'retry' }, 'body is still readable');
  assert.deepEqual(events.pop(), { fn: 'corpus-upload', action: 'reconcile', method: 'POST', status: 503, code: 'commit_outcome_unknown', message: 'retry' });

  // Non-JSON bodies keep a clipped message; no action query gives null.
  await m.withEdgeErrorLog('corpus-api', async () => new Response('x'.repeat(500), { status: 500 }), record)(req('GET', ''));
  const plain = events.pop();
  assert.equal(plain.action, null);
  assert.equal(plain.code, null);
  assert.equal(plain.message.length, 300);

  // An uncaught error is recorded and rethrown unchanged.
  const boom = new Error('kaboom');
  await assert.rejects(m.withEdgeErrorLog('corpus-cli', async () => { throw boom; }, record)(req()), (err) => err === boom);
  assert.deepEqual(events.pop(), { fn: 'corpus-cli', action: 'reconcile', method: 'POST', status: 500, code: null, message: 'kaboom' });

  // A failing recorder never changes the response.
  const brokenRecord = async () => { throw new Error('db down'); };
  const still = await m.withEdgeErrorLog('corpus-upload', async () => json({ error: 'x' }, 502), async (e) => brokenRecord(e).catch(() => {}))(req());
  assert.equal(still.status, 502);
  assert.match(read('supabase/functions/_shared/edge_errors.ts'), /catch \(err\) \{\n\s+console\.error\('\[edge_errors\] could not record a 5xx:'/, 'the default recorder swallows its own errors');
  assert.match(read('supabase/functions/_shared/edge_errors.ts'), /AbortSignal\.timeout\(RECORD_TIMEOUT_MS\)/);

  // Every function is wrapped.
  for (const fn of ['corpus-api', 'corpus-cli', 'corpus-upload', 'prompt-push']) {
    const src = read(`supabase/functions/${fn}/index.ts`);
    assert.match(src, new RegExp(`Deno\\.serve\\((?:nearDatabase\\('${fn}', )?withEdgeErrorLog\\('${fn}', async \\(req: Request\\)`), `${fn} records its 5xx responses`);
    assert.match(src, /import \{ withEdgeErrorLog \} from '\.\.\/_shared\/edge_errors\.ts';/);
  }

  // SQL: service-only table, all ten checks, index_incomplete not double-counted.
  const sqlPath = 'supabase/migrations/20261218010000_ops_health_edge_errors.sql';
  const sql = read(sqlPath);
  assert.equal(read('supabase/schema.sql').includes(sql.trim()), true, 'schema.sql must contain the ops_health_edge_errors migration verbatim');
  const code = sql.replace(/^\s*--.*$/gm, '');
  assert.match(code, /ALTER TABLE public\.edge_error_events ENABLE ROW LEVEL SECURITY;/);
  assert.match(code, /REVOKE ALL ON TABLE public\.edge_error_events FROM PUBLIC, anon, authenticated;/);
  assert.equal(/TO (anon|authenticated)\b/.test(code), false, 'edge error SQL is service-only');
  assert.match(code, /status INTEGER NOT NULL CHECK \(status BETWEEN 500 AND 599\)/);
  for (const id of ['cron_failed', 'cron_silent', 'job_http_errors', 'archives_missing', 'index_status', 'db_size', 'upload_system_errors', 'staged_needs_attention', 'storage_size', 'edge_errors']) {
    assert.match(code, new RegExp(`'id', '${id}'`), `report keeps check ${id}`);
  }
  assert.match(code, /COALESCE\(e\.code, ''\) <> 'index_incomplete'/);
  assert.match(code, /WHEN v_n >= 5 THEN 'fail' WHEN v_n > 0 THEN 'warn'/);
  assert.match(code, /DELETE FROM public\.edge_error_events e WHERE e\.at < now\(\) - interval '30 days';/);
  assert.match(code, /SET search_path = ''/);
  assert.match(read('supabase/functions/prompt-push/health.ts'), /edge_errors: '/, 'edge_errors has a notification label');
}
