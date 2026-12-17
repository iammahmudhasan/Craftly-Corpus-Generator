/**
 * Checks for durable upload intake: the staged-upload recovery state machine
 * (fake adapter) and the SQL guarantees of the durable_upload_intake migration
 * (staged bytes are never pruned unless recovered as a copy, duplicate checks use
 * the btree lookup table). Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild, transform } from 'esbuild';
import { readCorpusUploadSource } from './edge-sources.mjs';

function fakeAdapter(objects, opts = {}) {
  const records = [];
  const submitted = [];
  const removed = [];
  let clock = 0;
  const adapter = {
    listRecoverable: async () => objects,
    download: async (p) => {
      if (opts.downloadFails?.has(p)) throw new Error('gone');
      return new TextEncoder().encode(opts.bytes?.[p] ?? p);
    },
    sha256Hex: async (b) => `sha:${new TextDecoder().decode(b)}`,
    findActiveBySha: async (sha) => opts.active?.[sha] ?? null,
    findOriginalFilename: async (sha) => opts.names?.[sha] ?? null,
    identify: async (b) => ({ batch_id: `m-${new TextDecoder().decode(b)}`, content_sha256: null }),
    findActiveByIdentity: async (id) => opts.sameBatch?.[id.batch_id] ?? null,
    removeUnreferenced: async (p) => {
      removed.push(p);
      return true;
    },
    screen: async (b) => {
      const s = new TextDecoder().decode(b);
      if (s.includes('bad')) throw new Error('Case x: untraced number');
      return { format_version: 'r12.1-zip/1', batch_id: `b-${s}`, content_sha256: 'c', case_raw_hashes: ['h'], summary: {} };
    },
    submit: async (item) => {
      submitted.push(item);
      if (item.storage_path.includes('throw')) throw new Error('timeout');
      if (item.storage_path.includes('dupcontent')) return { status: 'skipped_duplicate', reason: 'Already uploaded (duplicate batch ID)', upload_id: null, corpus_seq: null };
      return { status: 'uploaded', reason: null, upload_id: `u-${item.storage_path}`, corpus_seq: 9000 + submitted.length };
    },
    finalize: async (id) => ({ ok: !id.includes('nofin'), corpus_seq: null, error: id.includes('nofin') ? 'occupied' : undefined }),
    record: async (r) => records.push(r),
    randomUuid: () => '00000000-0000-4000-8000-000000000000',
    now: () => (clock += opts.tick ?? 1),
  };
  return { adapter, records, submitted, removed };
}

const obj = (p) => ({ storage_path: `o1/.staging_${p}.zip`, owner_id: 'o1', size_bytes: 10, object_created_at: 't', attempts: 0 });

export async function runRecoveryChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'staged-recovery.mjs');
  await esbuild({ entryPoints: [path.resolve('supabase/functions/corpus-upload/staged_recovery.ts')], outfile, bundle: true, platform: 'node', format: 'esm' });
  const m = await import(pathToFileURL(outfile).href);
  const opts = { dryRun: false, minAgeMinutes: 20, limit: 10, budgetMs: 1000, recheck: false };

  // Happy path, retry copy in the same run, copy of a committed archive, gate failure, failed commit.
  // An edited re-zip of an archive already in the corpus (same manifest batch_id) that fails today's gate.
  const objects = [obj('a'), obj('a2'), obj('c'), obj('bad'), obj('throw'), obj('dupcontent'), obj('nofin'), obj('badedit')];
  const f = fakeAdapter(objects, {
    bytes: { [objects[1].storage_path]: objects[0].storage_path },
    active: { [`sha:${objects[2].storage_path}`]: { upload_id: 'u-old', corpus_seq: 42 } },
    sameBatch: { [`m-${objects[7].storage_path}`]: { upload_id: 'u-7', corpus_seq: 7651, match: 'batch_id' } },
    names: { [`sha:${objects[0].storage_path}`]: 'corpus (462).zip' },
  });
  const s = await m.recoverStagedUploads(f.adapter, opts);
  const by = Object.fromEntries(s.results.map((r) => [r.storage_path.split('_')[1], r]));
  assert.equal(by['a.zip'].status, 'recovered');
  assert.equal(by['a.zip'].original_filename, 'corpus (462).zip');
  assert.equal(f.submitted[0].uploaded_by, 'o1', 'recovered upload belongs to the folder owner');
  assert.equal(f.submitted[0].original_filename, 'corpus (462).zip');
  assert.equal(by['a2.zip'].status, 'duplicate_copy', 'second staged copy of the same bytes');
  assert.equal(by['c.zip'].status, 'duplicate_copy');
  assert.equal(by['c.zip'].corpus_seq, 42);
  assert.match(by['c.zip'].detail, /extra copy removed/);
  assert.deepEqual(f.removed, [objects[2].storage_path], 'only a byte-identical copy of an active archive is deleted');
  assert.equal(by['badedit.zip'].status, 'duplicate_copy', 'edited copy of an archive in the corpus is not a lost upload');
  assert.match(by['badedit.zip'].detail, /#7651 \(same manifest batch_id/);
  assert.equal(by['bad.zip'].status, 'needs_attention');
  assert.match(by['bad.zip'].detail, /untraced number/);
  assert.equal(by['throw.zip'].status, 'failed');
  assert.equal(by['dupcontent.zip'].status, 'duplicate_copy');
  assert.equal(by['nofin.zip'].status, 'recovered');
  assert.match(by['nofin.zip'].detail, /pending/);
  assert.equal(f.records.length, objects.length, 'every outcome is recorded');
  assert.equal(f.submitted.some((i) => i.storage_path.includes('bad') || i.storage_path.includes('a2')), false);

  // Dry run writes nothing.
  const d = fakeAdapter([obj('a'), obj('bad'), obj('c')], { active: { [`sha:${obj('c').storage_path}`]: { upload_id: 'u', corpus_seq: 1 } } });
  const ds = await m.recoverStagedUploads(d.adapter, { ...opts, dryRun: true });
  assert.deepEqual(ds.results.map((r) => r.status), ['would_recover', 'needs_attention', 'duplicate_copy']);
  assert.equal(d.records.length + d.submitted.length + d.removed.length, 0);

  // Download failure and time budget.
  const t = fakeAdapter([obj('x'), obj('y'), obj('z')], { downloadFails: new Set([obj('x').storage_path]), tick: 600 });
  const ts = await m.recoverStagedUploads(t.adapter, opts);
  assert.equal(ts.results[0].status, 'failed');
  assert.equal(ts.out_of_time, true);
  assert.ok(ts.examined < 3);

  // Options are clamped; admins get a dry run unless they ask otherwise (handler).
  assert.deepEqual(m.clampRecoveryOptions({ min_age_minutes: 1, limit: 999 }), { dryRun: false, minAgeMinutes: 15, limit: 50, budgetMs: 90000, recheck: false });
  assert.equal(m.clampRecoveryOptions({ recheck: true }).recheck, true);
  const handler = fs.readFileSync(path.resolve('supabase/functions/corpus-upload/staged_recovery_handler.ts'), 'utf8');
  assert.match(handler, /dry_run: fromCron \? false : body\.dry_run \?\? true/);
  assert.match(handler, /recheck: fromCron \? false : body\.recheck/, 'cron never re-examines needs_attention objects');
  const removeAt = handler.indexOf('async removeUnreferenced(');
  assert.ok(removeAt > 0);
  const removeBody = handler.slice(removeAt, handler.indexOf('finalize,', removeAt));
  assert.ok(removeBody.indexOf(".eq('storage_path', path)") < removeBody.indexOf('.remove([path])'), 'reference check precedes delete');
  assert.equal((handler.match(/\.remove\(/g) || []).length, 2, 'the handler deletes in two places only: byte-identical copies and admin discards');
  const discard = handler.slice(handler.indexOf('export async function handleDiscardStagedUploads('));
  assert.match(discard, /\.eq\('status', 'needs_attention'\)/, 'admin discard only touches needs_attention objects');
  assert.match(discard, /const dryRun = body\.dry_run !== false;/, 'admin discard is a dry run unless asked');
  assert.ok(discard.indexOf(".eq('storage_path', storage_path)") < discard.indexOf('.remove([storage_path])'), 'discard checks references before deleting');

  // Browser: a timed-out commit tells the contributor the file is saved, never to upload again.
  const cmOut = path.join(tempRoot, 'upload-commit-model.mjs');
  await esbuild({ entryPoints: [path.resolve('src/features/uploads/uploadCommit.model.ts')], outfile: cmOut, bundle: true, platform: 'node', format: 'esm' });
  const cm = await import(pathToFileURL(cmOut).href);
  const msg = cm.formatSavedPendingCommitReason('Batch database commit timed out');
  assert.match(msg, /saved on the server/);
  assert.equal(/re-select|upload it again\b(?! )/.test(msg.replace('do not need to upload it again', '')), false);
  const commitSvc = fs.readFileSync(path.resolve('src/features/uploads/uploadCommit.service.ts'), 'utf8');
  assert.match(commitSvc, /ambiguous \? formatSavedPendingCommitReason\(finalErrMsg\)/);

  // Browser: staging paths are keyed by file hash, so a retry reuses the object.
  const stage = fs.readFileSync(path.resolve('src/features/uploads/uploadStage.service.ts'), 'utf8');
  assert.match(stage, /stagingPathFor\(userId, stagingPrefix, resolvedSha256, batchId\)/);
  assert.match(stage, /if \(resolvedSha256\) \{[\s\S]{0,300}storageError = null;/, 'an existing object at a hash path is reused');
  const smOut = path.join(tempRoot, 'upload-stage.mjs');
  const stageFn = stage.slice(stage.indexOf('export function stagingPathFor('), stage.indexOf('/** Upload a single ZIP'));
  fs.writeFileSync(smOut, (await transform(stageFn, { loader: 'ts', format: 'esm' })).code);
  const sm = await import(pathToFileURL(smOut).href);
  const hex = 'a'.repeat(64);
  assert.equal(sm.stagingPathFor('u', '.staging_', hex, 'b1'), `u/.staging_${hex}.zip`);
  assert.equal(sm.stagingPathFor('u', '.staging_', hex, 'b2'), sm.stagingPathFor('u', '.staging_', hex, 'b1'), 'same file, same path');
  assert.equal(sm.stagingPathFor('u', '.staging_', null, 'b1'), 'u/.staging_b1.zip');
  assert.equal(sm.stagingPathFor('u', '.staging_', '../x', 'b1'), 'u/.staging_b1.zip');

  // SQL guarantees: owners may delete only their own unreferenced staging objects.
  const cleanupSql = fs.readFileSync(path.resolve('supabase/migrations/20261217200000_staging_cleanup.sql'), 'utf8');
  assert.equal(fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8').includes(cleanupSql.trim()), true, 'schema.sql must contain the staging_cleanup migration verbatim');
  const policy = cleanupSql.slice(cleanupSql.indexOf('CREATE POLICY "Owners delete own unreferenced staging objects"'));
  const using = policy.slice(0, policy.indexOf(');') + 2);
  assert.match(using, /FOR DELETE/);
  assert.match(using, /storage\.foldername\(name\)\)\[1\]\) = lower\(\(SELECT auth\.uid\(\)\)::text\)/, 'own folder only');
  assert.match(using, /private\.is_unreferenced_staging_object\(name\)/);
  const helper = cleanupSql.slice(cleanupSql.indexOf('FUNCTION private.is_unreferenced_staging_object('), cleanupSql.indexOf('$$;'));
  assert.match(helper, /\\\.staging_\[\^\/\]\+\\\.zip\$/, 'only .staging_ objects, never archives');
  assert.match(helper, /NOT EXISTS \(SELECT 1 FROM public\.corpus_uploads u WHERE u\.storage_path = p_name\)/);
  assert.match(cleanupSql, /CREATE INDEX IF NOT EXISTS idx_corpus_uploads_storage_path/);
  assert.match(cleanupSql, /REVOKE ALL ON FUNCTION public\.list_recoverable_staged_uploads\(INTEGER, INTEGER, BOOLEAN\) FROM PUBLIC, anon, authenticated;/);

  // Fast intake: compact case-hash key, no GIN overlap, batch sync on insert.
  const fastSql = fs.readFileSync(path.resolve('supabase/migrations/20261217210000_fast_intake_lookups.sql'), 'utf8');
  const batchSql = fs.readFileSync(path.resolve('supabase/migrations/20261217220000_fast_batch_insert.sql'), 'utf8');
  const schemaText = fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8');
  for (const [name, text] of [['fast_intake_lookups', fastSql], ['fast_batch_insert', batchSql]]) {
    assert.equal(schemaText.includes(text.trim()), true, `schema.sql must contain the ${name} migration verbatim`);
  }
  assert.match(fastSql, /hkey BIGINT GENERATED ALWAYS AS \(hashtextextended\(hash, 0\)\) STORED/);
  assert.match(fastSql, /PRIMARY KEY \(hkey, upload_id\)/);
  assert.match(fastSql, /DROP INDEX IF EXISTS public\.idx_corpus_uploads_active_v21_case_hashes;/);
  for (const fn of ['private.active_case_hash_matches', 'public.find_active_case_hash_upload']) {
    const body = fastSql.slice(fastSql.indexOf(`FUNCTION ${fn}(`));
    assert.match(body.slice(0, body.indexOf('$$;')), /x\.hkey = hashtextextended\(k\.hash, 0\) AND x\.hash = k\.hash/, `${fn} must probe hkey and compare the full hash`);
  }
  assert.match(fastSql, /REVOKE ALL ON FUNCTION public\.find_active_case_hash_upload\(TEXT\[\]\) FROM PUBLIC, anon, authenticated;/);
  assert.match(fastSql, /cron\.schedule\('warm-intake-indexes', '\*\/5 \* \* \* \*'/);
  assert.match(batchSql, /REFERENCING NEW TABLE AS new_rows\s+FOR EACH STATEMENT\s+EXECUTE FUNCTION private\.sync_corpus_case_hashes_on_insert\(\)/);
  assert.match(batchSql, /AFTER UPDATE OF v21_case_raw_hashes ON public\.corpus_uploads\s+FOR EACH ROW/, 'edits keep the per-row sync');
  assert.match(batchSql, /REFERENCING OLD TABLE AS old_rows\s+FOR EACH STATEMENT\s+EXECUTE FUNCTION private\.delete_corpus_case_hashes_on_delete\(\)/, 'deletes replace ON DELETE CASCADE');
  assert.equal(/verify_corpus_upload_storage_object/.test(batchSql.replace(/^--.*$/gm, '')), false, 'the storage existence check is not weakened');
  const edgeIndex = readCorpusUploadSource();
  assert.equal(edgeIndex.includes(".overlaps('v21_case_raw_hashes'"), false, 'no reader of the dropped GIN index');
  assert.match(edgeIndex, /rpc\('find_active_case_hash_upload'/);

  // The write-only case-key table is retired: nothing writes or reads it.
  const keysSql = fs.readFileSync(path.resolve('supabase/migrations/20261217230000_retire_case_keys.sql'), 'utf8');
  assert.equal(schemaText.includes(keysSql.trim()), true, 'schema.sql must contain the retire_case_keys migration verbatim');
  const keysCode = keysSql.replace(/^--.*$/gm, '');
  assert.equal(/INSERT INTO public\.corpus_index_keys/.test(keysCode), false, 'the commit RPC no longer writes case keys');
  assert.match(keysCode, /TRUNCATE TABLE public\.corpus_index_keys;/);
  assert.equal(/TRUNCATE[^;]*CASCADE/i.test(keysCode), false, 'emptying the key table must not cascade');
  assert.match(keysCode, /GRANT EXECUTE ON FUNCTION public\.commit_screened_corpus_batch\(JSONB\) TO service_role;/);
  assert.equal(/corpus_index_keys/.test(edgeIndex), false, 'no edge reader of corpus_index_keys');

  // SQL guarantees.
  const sql = fs.readFileSync(path.resolve('supabase/migrations/20261217190000_durable_upload_intake.sql'), 'utf8');
  const schema = fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8');
  assert.equal(schema.includes(sql.trim()), true, 'schema.sql must contain the durable_upload_intake migration verbatim');
  assert.equal(sql.includes('v21_case_raw_hashes &&'), false, 'duplicate checks must use corpus_case_hashes, not the GIN overlap');
  assert.equal((sql.match(/private\.active_case_hash_matches\(/g) || []).length >= 4, true);
  const orphan = sql.slice(sql.indexOf('FUNCTION public.list_orphaned_corpus_storage_objects('));
  assert.match(orphan.slice(0, orphan.indexOf('$$;')), /o\.name NOT LIKE '%\/\.staging_%'\s+OR EXISTS \([\s\S]*?r\.status = 'duplicate_copy'/, 'orphan cleanup must keep unrecovered staging objects');
  for (const t of ['corpus_case_hashes', 'staged_upload_recoveries']) {
    assert.equal(sql.includes(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`), true, `${t} RLS`);
    assert.equal(sql.includes(`REVOKE ALL ON public.${t} FROM PUBLIC, anon, authenticated;`), true, `${t} revoke`);
  }
  for (const fn of ['list_recoverable_staged_uploads(INTEGER, INTEGER)', 'record_staged_upload_recovery(TEXT, UUID, BIGINT, TEXT, TEXT, TEXT, UUID, INTEGER, TIMESTAMPTZ)', 'verify_staged_recovery_secret(TEXT)', 'schedule_staged_upload_recovery(TEXT)']) {
    assert.equal(sql.includes(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated;`), true, `${fn} must be service-only`);
  }
}
