/**
 * Upload load safety (upload_load_safety migration, docs/runbooks/load-and-security.md):
 * no realtime fan-out of corpus_uploads, backpressure on Supabase Storage, bounded commit
 * concurrency, a one-minute offload to R2 that also empties corpus-staging, and clients
 * that wait and retry when the server is busy. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const MIGRATION = 'supabase/migrations/20261222020000_upload_load_safety.sql';
const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

async function bundle(tempRoot, entry, name) {
  const out = path.join(tempRoot, `${name}.mjs`);
  await build({ entryPoints: [path.resolve(entry)], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent', external: ['@supabase/*'] });
  return import(pathToFileURL(out).href);
}

export async function runLoadSafetyChecks(tempRoot) {
  const sql = read(MIGRATION);
  const schema = read('supabase/schema.sql');
  for (const doc of [sql, schema]) {
    assert.match(doc, /ALTER PUBLICATION supabase_realtime DROP TABLE public\.corpus_uploads;/, 'corpus_uploads leaves the realtime publication');
    assert.match(doc, /CREATE OR REPLACE FUNCTION public\.corpus_change_marker\(p_scope TEXT DEFAULT 'mine'\)/, 'tabs poll a change marker');
    assert.match(doc, /AND private\.corpus_upload_room\(\(SELECT auth\.uid\(\)\)\) IS NULL/, 'the staging insert policy obeys the room check');
    assert.match(doc, /629145600/, 'storage ceiling of 600 MB');
    assert.match(doc, /pg_try_advisory_xact_lock\(hashtext\('craftly\.commit_slot'\), i\)/, 'commit slots never wait');
    assert.match(doc, /ERRCODE = '55P03'/, 'a full slot set is a lock-not-available error');
    assert.match(doc, /set_config\(''lock_timeout'', ''4s'', true\)/, 'the index admit lock waits at most four seconds');
    assert.match(doc, /cron\.schedule\('r2-archive-offload', '\* \* \* \* \*'/, 'the offload runs every minute');
    assert.match(doc, /FUNCTION public\.list_storage_sweep_objects/, 'stale staging objects can be listed for the sweep');
  }
  // ADR 0058: what the server has decided about does not block the next upload.
  const settled = read('supabase/migrations/20270101000000_settled_staging.sql');
  assert.ok(schema.trimEnd().includes(settled.trim()), 'schema.sql carries the settled_staging migration');
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.refresh_upload_capacity\(\) TO service_role;/);
  // The 'mine' marker reads one trigger-kept row (0.2 ms), not every row of the caller (29 ms).
  const cheap = read('supabase/migrations/20261222030000_cheap_change_marker.sql');
  for (const doc of [cheap, schema]) assert.match(doc, /FROM public\.corpus_leaderboard_stats l WHERE l\.user_id = v_uid/);
  assert.ok(schema.lastIndexOf('FROM public.corpus_leaderboard_stats l WHERE l.user_id = v_uid') > schema.lastIndexOf("FROM public.corpus_uploads u\n    WHERE u.uploaded_by = v_uid"), 'schema.sql ends with the cheap marker');
  assert.doesNotMatch(sql, /GRANT EXECUTE ON FUNCTION public\.list_storage_sweep_objects\(TEXT, INTEGER\) TO authenticated/, 'the sweep list is service-only');

  // No browser code subscribes to corpus_uploads or the leaderboard stats over realtime.
  for (const rel of ['src/features/uploads/uploadsData.service.ts', 'src/features/leaderboard/leaderboard.service.ts']) {
    const src = read(rel);
    assert.doesNotMatch(src, /table: 'corpus_uploads'/, `${rel} does not subscribe to corpus_uploads`);
    assert.doesNotMatch(src, /table: params\.statsTable/, `${rel} does not subscribe to the stats table`);
    assert.match(src, /startChangePoller\(/, `${rel} polls the change marker`);
  }
  assert.match(read('src/lib/changePoller.ts'), /startPoll\(/, 'the wait between questions is in lib/poll (quick-pages.checks.mjs)');

  // Browser backpressure.
  const bp = await bundle(tempRoot, 'src/features/uploads/uploadBackpressure.model.ts', 'backpressure-model');
  assert.equal(bp.isCommitBusyError({ code: '55P03', message: 'craftly_busy: every upload commit slot is in use' }), true);
  assert.equal(bp.isCommitBusyError({ message: 'craftly_busy: x' }), true);
  assert.equal(bp.isCommitBusyError({ code: '23505', message: 'duplicate key' }), false);
  assert.equal(bp.isCommitBusyError(null), false);
  assert.equal(bp.busyBackoffMs(0, () => 0), 2000);
  assert.equal(bp.busyBackoffMs(3, () => 0), 16000);
  assert.equal(bp.busyBackoffMs(10, () => 0), 30000, 'backoff is capped at 30 s');
  assert.equal(bp.retryAfterMs(1, () => 0.5), 5000, 'Retry-After is at least 5 s');
  assert.equal(bp.retryAfterMs(600, () => 0.5), 120000, 'Retry-After is at most 2 minutes');
  const stage = read('src/features/uploads/uploadStage.service.ts');
  assert.match(stage, /await waitRoom\(\)/, 'the browser waits for room before staging');
  assert.match(stage, /row-level security/i, 'a policy refusal is checked against the room before failing');
  const commit = read('src/features/uploads/uploadCommit.service.ts');
  assert.match(commit, /isCommitBusyError\(rpcError\) && busyRetries < COMMIT_BUSY_MAX_RETRIES/, 'busy commits back off without using up attempts');

  // CLI retries only busy refusals.
  const { fetchWithBusyRetry, busyWaitMs } = await import(pathToFileURL(path.resolve('scripts/lib/cli-busy-retry.mjs')).href);
  const mk = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers });
  let calls = 0;
  const slept = [];
  const ok = await fetchWithBusyRetry(
    async () => (++calls < 3 ? mk(503, { code: 'storage_busy', retry_after_seconds: 60 }, { 'Retry-After': '60' }) : mk(200, { ok: true })),
    'https://x', () => ({}), { sleep: async (ms) => slept.push(ms), log: () => {} }
  );
  assert.equal(ok.status, 200); assert.equal(calls, 3); assert.ok(slept[0] >= 60000 && slept[0] <= 78000, 'honours Retry-After');
  calls = 0;
  const rejected = await fetchWithBusyRetry(async () => { calls++; return mk(503, { code: 'atomic_commit_failed' }); }, 'https://x', () => ({}), { sleep: async () => {}, log: () => {} });
  assert.equal(rejected.status, 503); assert.equal(calls, 1, 'a non-busy 503 is not retried');
  calls = 0;
  await fetchWithBusyRetry(async () => { calls++; return mk(429, {}); }, 'https://x', () => ({}), { sleep: async () => {}, log: () => {}, maxTries: 4 });
  assert.equal(calls, 4, 'gives up after maxTries');
  assert.equal(busyWaitMs(0, null, null, () => 0), 2000);
  assert.equal(busyWaitMs(9, null, null, () => 0), 30000);
  const cli = read('scripts/lib/cli-upload.mjs');
  assert.equal((cli.match(/fetchWithBusyRetry\(fetchImpl/g) || []).length, 3, 'direct, prepare and commit calls retry when busy');

  // Edge: backpressure responses, no staging copies, fast offload with sweep.
  const capacity = read('supabase/functions/corpus-upload/upload_capacity.ts');
  assert.match(capacity, /'Retry-After': String\(retryAfter\)/);
  assert.match(capacity, /rpc\('take_upload_token'/, 'non-admin API uploads are rate limited');
  assert.match(sql, /FUNCTION public\.take_upload_token\(p_user UUID, p_per_minute INTEGER DEFAULT 300, p_per_hour INTEGER DEFAULT 6000\)/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.take_upload_token\(UUID, INTEGER, INTEGER\) TO service_role;/);
  assert.match(read('supabase/functions/corpus-upload/api_zip_screen.ts'), /uploadCapacityRefusal\(supabaseAdmin, caller\.userId, caller\.isAdmin\)/);
  assert.match(read('supabase/functions/corpus-upload/cli_routes.ts'), /uploadCapacityRefusal\(supabaseAdmin, caller\.userId, caller\.isAdmin\)/);
  for (const rel of ['api_zip_screen.ts', 'api_zip_publish.ts']) {
    assert.doesNotMatch(read(`supabase/functions/corpus-upload/${rel}`), /from\('corpus-staging'\)\.upload/, `${rel} writes no staging copy`);
  }
  const net = read('supabase/functions/corpus-upload/upload_failure_net.ts');
  assert.match(net, /BACKPRESSURE_CODES = new Set\(\['storage_busy', 'queue_full', 'commit_busy'\]\)/, 'busy refusals are not recorded as failures');
  const offload = read('supabase/functions/corpus-upload/r2_offload.ts');
  assert.match(offload, /clampInt\(body\.limit, 1, 500, scheduled \? 500 : 20\)/);
  assert.match(offload, /clampInt\(body\.min_age_minutes, 1, 10080, scheduled \? 1 : 30\)/);
  assert.match(offload, /SCHEDULED_BUDGET_MS = 40_000/, 'a scheduled run ends before the next minute');
  assert.match(offload, /sweepSupabaseStorage\(/);
  assert.match(offload, /scheduled && housekeeping \? await sweepSupabaseStorage/, 'an idle minute does not scan storage');
  assert.match(offload, /rpc\('refresh_upload_capacity'\)/);
  const sweep = read('supabase/functions/corpus-upload/storage_sweep.ts');
  const putAt = sweep.indexOf('r2PutVerified(');
  const removeAt = sweep.indexOf('from(bucket).remove(');
  assert.ok(putAt > 0 && removeAt > putAt, 'a staging object is removed only after its verified R2 copy');
}
