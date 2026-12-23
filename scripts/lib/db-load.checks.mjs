/**
 * Checks that keep the shared-CPU database free for sign-in and uploads: the coverage
 * snapshot is cached, the storage/index audit reads no case-hash array and skips a
 * clean result under two minutes old, no edge fallback loads whole tables, API keys
 * write last_used_at at most every 10 minutes, and open tabs poll the upload list's
 * change marker at most every 30 seconds and not while hidden. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const MIGRATION = 'supabase/migrations/20261219020000_upload_path_speed.sql';
const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

export async function runDbLoadChecks(tempRoot) {
  // Supabase's safeupdate guard refuses DELETE/UPDATE without WHERE on API requests:
  // a bare DELETE in a trigger made every CLI upload commit fail.
  const fix = read('supabase/migrations/20261219050000_coverage_cache_clear_where.sql');
  assert.match(fix, /DELETE FROM private\.corpus_coverage_snapshot_cache WHERE true;/, 'the cache trigger passes the safeupdate guard');
  // A database error with a code is a rolled-back commit, not an unknown outcome.
  const httpOut = path.join(tempRoot, 'upload-http-check.mjs');
  await build({ entryPoints: [path.resolve('supabase/functions/corpus-upload/upload_http.ts')], outfile: httpOut, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  const { classifyCommitError } = await import(pathToFileURL(httpOut).href);
  assert.deepEqual(classifyCommitError({ code: '21000', message: 'DELETE requires a WHERE clause' }), { definite: true, retryable: false });
  assert.deepEqual(classifyCommitError({ code: '57014', message: 'statement timeout' }), { definite: true, retryable: true });
  assert.deepEqual(classifyCommitError({ message: 'TypeError: fetch failed' }), { definite: false, retryable: true });
  for (const rel of ['supabase/functions/corpus-upload/api_zip_publish.ts', 'supabase/functions/corpus-upload/cli_routes.ts']) {
    assert.match(read(rel), /classifyCommitError\(/, `${rel}: commit errors are classified, not all reported as unknown`);
  }
  for (const name of fs.readdirSync(path.resolve('supabase/migrations')).filter((n) => n >= '20261219050000')) {
    assert.doesNotMatch(read(`supabase/migrations/${name}`), /\bDELETE FROM [\w.]+\s*;/, `${name}: DELETE needs a WHERE clause (safeupdate)`);
  }
  const sql = read(MIGRATION);
  assert.match(sql, /^SET lock_timeout = '3s';$/m, 'the migration must never wait behind live traffic');
  assert.doesNotMatch(sql, /ALTER TABLE public\.corpus_uploads/, 'corpus_uploads is not altered (a rewrite locks it and floods Realtime)');
  assert.ok(sql.trimEnd().endsWith('FOR EACH ROW EXECUTE FUNCTION private.track_corpus_upload_hashes();'), 'the corpus_uploads trigger is created last');
  const audit = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.run_corpus_storage_and_index_audit'), sql.indexOf('-- 2. Coverage snapshot'));
  assert.doesNotMatch(audit, /cardinality\(/, 'the audit reads no case-hash array');
  assert.match(audit, /FROM private\.corpus_uploads_with_hashes f/, 'the audit reads the side table');
  assert.match(audit, /now\(\) - interval '2 minutes'/, 'a clean audit under two minutes old stands');
  assert.match(audit, /'audited_at', now\(\)/, 'the audit records when it ran');
  const singleFlight = read('supabase/migrations/20261222070000_audit_single_flight.sql');
  assert.ok(read('supabase/schema.sql').includes(singleFlight.trim()), 'schema.sql holds the audit_single_flight migration verbatim');
  assert.match(singleFlight, /interval ''10 minutes''/, 'a clean audit stands for ten minutes');
  assert.match(singleFlight, /pg_try_advisory_xact_lock/, 'one audit at a time');
  assert.match(sql, /c\.computed_at > now\(\) - interval '6 hours'/, 'the coverage snapshot is cached');
  for (const table of ['corpus_index_cases', 'corpus_index_batches', 'corpus_coverage_targets']) {
    assert.match(sql, new RegExp(`OR TRUNCATE ON public\\.${table}\\s+FOR EACH STATEMENT EXECUTE FUNCTION private\\.clear_corpus_coverage_snapshot_cache\\(\\)`), `${table} changes clear the cache`);
  }
  const body = sql.slice(sql.indexOf('-- 1. Which uploads carry case hashes'));
  assert.ok(read('supabase/schema.sql').includes(body.trim()), 'schema.sql must hold the upload path speed section verbatim');

  const reconcile = read('supabase/functions/corpus-upload/index_reconcile_slice.ts');
  const auditFn = reconcile.slice(reconcile.indexOf('export async function auditStorageAndIndexReadOnly'));
  assert.doesNotMatch(auditFn, /fetchAllRows|from\('corpus_uploads'\)/, 'no fallback loads every upload row');
  // An audit that was cut off is not started again by the next upload, and opens no hash list.
  const light = read('supabase/migrations/20261226030000_light_audit.sql');
  assert.ok(read('supabase/schema.sql').includes(light.trim()), 'schema.sql holds the light_audit migration verbatim');
  assert.match(light, /< \(CASE WHEN v_ready THEN 600 ELSE 60 END\) THEN[\s\S]{0,120}END IF;\s+PERFORM setval\('private\.corpus_audit_tried_at'/, 'a try counts also when it is cut off');
  assert.match(light, /pg_try_advisory_xact_lock/, 'one audit at a time');
  assert.match(light, /NOT EXISTS \(SELECT 1 FROM private\.corpus_uploads_with_hashes f WHERE f\.upload_id = u\.id\)/);
  assert.doesNotMatch(read('supabase/functions/corpus-upload/contributors_summary.ts'), /from\('corpus_uploads'\)/, 'a slow count is not replaced by reading every upload');
  const inventory = read('supabase/functions/corpus-upload/storage_inventory.ts');
  assert.doesNotMatch(inventory, /from\('corpus_index_cases'\)/, 'no fallback reads the whole case index');
  assert.match(inventory, /coverage_unavailable: true/, 'a failed snapshot answers with an empty one');

  const outfile = path.join(tempRoot, 'key-usage.mjs');
  await build({ entryPoints: [path.resolve('supabase/functions/_shared/key_usage.ts')], outfile, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  const { keyUsageIsStale, KEY_USAGE_REFRESH_MS } = await import(pathToFileURL(outfile).href);
  const now = Date.parse('2026-12-19T12:00:00Z');
  assert.equal(keyUsageIsStale(null, now), true);
  assert.equal(keyUsageIsStale(new Date(now - 60_000).toISOString(), now), false);
  assert.equal(keyUsageIsStale(new Date(now - KEY_USAGE_REFRESH_MS).toISOString(), now), true);
  for (const file of ['supabase/functions/corpus-api/index.ts', 'supabase/functions/corpus-cli/index.ts', 'supabase/functions/corpus-upload/caller_auth.ts']) {
    const src = read(file);
    assert.match(src, /await touchKeyUsage\(supabaseAdmin, key(Record|Row)\);/, `${file} refreshes key usage through touchKeyUsage`);
    assert.doesNotMatch(src, /update\(\{ last_used_at/, `${file} does not write last_used_at on every request`);
  }

  const exempt = read('supabase/migrations/20261219030000_bulk_download_admins_exempt.sql');
  assert.match(exempt, /AND NOT \(lower\(COALESCE\(p\.role, ''\)\) = 'admin' OR COALESCE\(p\.is_ceo, false\)\)/, 'admin and CEO downloads are not counted as bulk downloads');
  assert.match(exempt, /WHEN v_n >= 1000 THEN 'fail' WHEN v_n >= 200 THEN 'warn'/, 'other accounts are still alerted');
  assert.ok(read('supabase/schema.sql').includes(exempt.slice(exempt.indexOf('CREATE OR REPLACE FUNCTION public.get_ops_health_report')).trim()), 'schema.sql holds the redefined report');
  assert.match(read('supabase/functions/corpus-api/index.ts'), /await retryDbRead\(\(\) => archiveQuery\)/, 'the archive lookup is retried');
  const retryOut = path.join(tempRoot, 'db-retry.mjs');
  await build({ entryPoints: [path.resolve('supabase/functions/_shared/db_retry.ts')], outfile: retryOut, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  const { retryDbRead } = await import(pathToFileURL(retryOut).href);
  let calls = 0;
  const ok = await retryDbRead(async () => (++calls < 3 ? { error: { message: 'statement timeout' } } : { error: null, data: 1 }), [0, 0]);
  assert.equal(ok.data, 1); assert.equal(calls, 3);
  calls = 0;
  const failed = await retryDbRead(async () => { calls += 1; return { error: { message: 'down' } }; }, [0, 0]);
  assert.ok(failed.error); assert.equal(calls, 3, 'gives up after two retries');

  // Upload-list reloads come from change polling now (load-safety.checks.mjs), not realtime.
  const uploadsSvc = read('src/features/uploads/uploadsData.service.ts');
  assert.match(uploadsSvc, /UPLOADS_POLL_MIN_MS = 30000/, 'the upload list polls its change marker at most every 30 seconds');
  assert.match(read('src/lib/poll.ts'), /document\.visibilityState === 'hidden'/, 'hidden tabs do not poll');
}
