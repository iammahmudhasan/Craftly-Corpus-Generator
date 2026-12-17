/**
 * Checks for retiring the legacy V21 index: its case hashes move into the
 * intake duplicate index first, without touching serials or deleting data.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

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
}
