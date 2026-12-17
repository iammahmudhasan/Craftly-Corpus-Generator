/**
 * Checks for retiring the legacy V21 index: its case hashes move into the
 * intake duplicate index first, without touching serials or deleting data.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readCorpusUploadSource } from './edge-sources.mjs';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');
const code = (p) => read(p).replace(/^\s*--.*$/gm, '');

export async function runLegacyChecks() {
  const schema = read('supabase/schema.sql');
  const backfillPath = 'supabase/migrations/20261218005000_legacy_case_hashes_backfill.sql';
  assert.equal(schema.includes(read(backfillPath).trim()), true, 'schema.sql must contain the legacy_case_hashes_backfill migration verbatim');
  const backfill = code(backfillPath);
  assert.match(backfill, /UPDATE public\.corpus_uploads u\s+SET v21_case_raw_hashes = m\.hashes/);
  assert.match(backfill, /u\.corpus_seq IS NOT NULL/, 'only rows with a serial (no renumbering, no duplicate assertion)');
  assert.match(backfill, /u\.is_trashed = false/);
  assert.match(backfill, /COALESCE\(u\.v21_case_raw_hashes, ARRAY\[\]::TEXT\[\]\) \|\| l\.hashes/, 'existing hashes are kept');
  assert.equal(/\b(DELETE|TRUNCATE|DROP)\b/i.test(backfill), false, 'the backfill removes nothing');
  assert.equal(/corpus_seq\s*=/.test(backfill.replace(/corpus_seq IS NOT NULL/g, '')), false, 'serials are never written');

  const dupPath = 'supabase/migrations/20261218006000_duplicate_check_case_hashes.sql';
  assert.equal(schema.includes(read(dupPath).trim()), true, 'schema.sql must contain the duplicate_check_case_hashes migration verbatim');
  const dup = code(dupPath);
  assert.equal(dup.includes('corpus_index_cases'), false, 'duplicate checks no longer read the legacy case table');
  assert.match(dup, /private\.active_case_hash_matches\(v_all_case_hashes, NULL\)/);
  for (const t of ["'sha256'", "'content_sha256'", "'v21_batch_id'", "'v21_case_content'", "'indexed_batch_sha'", "'indexed_batch_id'"]) {
    assert.equal(dup.includes(`THEN ${t}`), true, `match type ${t} is kept`);
  }
  assert.match(dup, /SET statement_timeout = '30s'/);
  assert.match(dup, /GRANT EXECUTE ON FUNCTION public\.check_corpus_duplicates_batch\(JSONB\) TO authenticated, service_role;/);

  // Edge intake no longer pulls the legacy index (view_json, role targets) into memory.
  const edge = readCorpusUploadSource();
  assert.equal(/from\('corpus_role_targets'\)/.test(edge), false, 'role targets are not loaded');
  assert.equal(/select\([^)]*view_json/.test(edge), false, 'view_json is not loaded');
  assert.match(edge, /rpc\('find_active_case_hash_upload', \{ p_hashes: caseHashes \}\)/, 'API upload checks case hashes in the database');
  const signed = read('supabase/functions/corpus-upload/signed_cli_upload.ts');
  const commitDup = signed.indexOf('const commitDup = await adapter.findDuplicateUpload(');
  assert.ok(commitDup > 0 && commitDup < signed.indexOf('await adapter.loadDiversityContext()'), 'signed commit re-checks duplicates before the diversity check');

  // Legacy projections retired: the commit RPC stops writing them and the data is dropped.
  const retirePath = 'supabase/migrations/20261218007000_retire_legacy_projections.sql';
  assert.equal(schema.includes(read(retirePath).trim()), true, 'schema.sql must contain the retire_legacy_projections migration verbatim');
  const retire = code(retirePath);
  const commitFn = retire.slice(retire.indexOf('CREATE OR REPLACE FUNCTION public.commit_screened_corpus_batch'), retire.indexOf('ALTER TABLE public.corpus_index_cases'));
  assert.ok(commitFn.length > 1000, 'commit_screened_corpus_batch is redefined');
  for (const gone of ['view_json', 'novelty_signals', 'corpus_role_targets', 'role_pairs']) {
    assert.equal(commitFn.includes(gone), false, `commit_screened_corpus_batch no longer uses ${gone}`);
  }
  assert.match(commitFn, /c\.cid = v_case->>'cid'\s+OR c\.raw_sha256 = v_case->>'raw_sha256'\s+OR c\.norm_sha256 = v_case->>'norm_sha256'/, 'the legacy duplicate guard stays');
  assert.match(commitFn, /'repeated_workflow'/);
  assert.match(retire, /DROP COLUMN IF EXISTS view_json,\s+DROP COLUMN IF EXISTS novelty_signals;/);
  assert.match(retire, /TRUNCATE TABLE public\.corpus_role_targets;/);
  assert.equal(/CASCADE|DROP TABLE|corpus_index_batches/.test(retire.slice(retire.indexOf('ALTER TABLE public.corpus_index_cases'))), false, 'nothing else is removed');
  assert.match(read('docs/decisions/0013-retire-legacy-projections.md'), /craftly-2026-12-17-legacy-v21\.dump\.gpg/, 'the ADR names the permanent copy');
}
