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
import { build as esbuild } from 'esbuild';

function fakeAdapter(objects, opts = {}) {
  const records = [];
  const submitted = [];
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
  return { adapter, records, submitted };
}

const obj = (p) => ({ storage_path: `o1/.staging_${p}.zip`, owner_id: 'o1', size_bytes: 10, object_created_at: 't', attempts: 0 });

export async function runRecoveryChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'staged-recovery.mjs');
  await esbuild({ entryPoints: [path.resolve('supabase/functions/corpus-upload/staged_recovery.ts')], outfile, bundle: true, platform: 'node', format: 'esm' });
  const m = await import(pathToFileURL(outfile).href);
  const opts = { dryRun: false, minAgeMinutes: 20, limit: 10, budgetMs: 1000 };

  // Happy path, retry copy in the same run, copy of a committed archive, gate failure, failed commit.
  const objects = [obj('a'), obj('a2'), obj('c'), obj('bad'), obj('throw'), obj('dupcontent'), obj('nofin')];
  const f = fakeAdapter(objects, {
    bytes: { [objects[1].storage_path]: objects[0].storage_path },
    active: { [`sha:${objects[2].storage_path}`]: { upload_id: 'u-old', corpus_seq: 42 } },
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
  assert.equal(by['bad.zip'].status, 'needs_attention');
  assert.match(by['bad.zip'].detail, /untraced number/);
  assert.equal(by['throw.zip'].status, 'failed');
  assert.equal(by['dupcontent.zip'].status, 'duplicate_copy');
  assert.equal(by['nofin.zip'].status, 'recovered');
  assert.match(by['nofin.zip'].detail, /pending/);
  assert.equal(f.records.length, objects.length, 'every outcome is recorded');
  assert.equal(f.submitted.some((i) => i.storage_path.includes('bad') || i.storage_path.includes('a2')), false);

  // Dry run writes nothing.
  const d = fakeAdapter([obj('a'), obj('bad')]);
  const ds = await m.recoverStagedUploads(d.adapter, { ...opts, dryRun: true });
  assert.deepEqual(ds.results.map((r) => r.status), ['would_recover', 'needs_attention']);
  assert.equal(d.records.length + d.submitted.length, 0);

  // Download failure and time budget.
  const t = fakeAdapter([obj('x'), obj('y'), obj('z')], { downloadFails: new Set([obj('x').storage_path]), tick: 600 });
  const ts = await m.recoverStagedUploads(t.adapter, opts);
  assert.equal(ts.results[0].status, 'failed');
  assert.equal(ts.out_of_time, true);
  assert.ok(ts.examined < 3);

  // Options are clamped; admins get a dry run unless they ask otherwise (handler).
  assert.deepEqual(m.clampRecoveryOptions({ min_age_minutes: 1, limit: 999 }), { dryRun: false, minAgeMinutes: 15, limit: 50, budgetMs: 90000 });
  const handler = fs.readFileSync(path.resolve('supabase/functions/corpus-upload/staged_recovery_handler.ts'), 'utf8');
  assert.match(handler, /dry_run: fromCron \? false : body\.dry_run \?\? true/);
  assert.equal(/storage\.from\('corpus-archives'\)\.remove/.test(handler + fs.readFileSync(path.resolve('supabase/functions/corpus-upload/staged_recovery.ts'), 'utf8')), false, 'recovery must never delete objects');

  // Browser: a timed-out commit tells the contributor the file is saved, never to upload again.
  const cmOut = path.join(tempRoot, 'upload-commit-model.mjs');
  await esbuild({ entryPoints: [path.resolve('src/features/uploads/uploadCommit.model.ts')], outfile: cmOut, bundle: true, platform: 'node', format: 'esm' });
  const cm = await import(pathToFileURL(cmOut).href);
  const msg = cm.formatSavedPendingCommitReason('Batch database commit timed out');
  assert.match(msg, /saved on the server/);
  assert.equal(/re-select|upload it again\b(?! )/.test(msg.replace('do not need to upload it again', '')), false);
  const commitSvc = fs.readFileSync(path.resolve('src/features/uploads/uploadCommit.service.ts'), 'utf8');
  assert.match(commitSvc, /ambiguous \? formatSavedPendingCommitReason\(finalErrMsg\)/);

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
