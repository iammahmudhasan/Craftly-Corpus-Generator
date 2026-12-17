/**
 * Checks for the backend hardening migration: trigger functions are not
 * callable as RPCs, RLS policies evaluate auth helpers once per statement,
 * no table keeps two permissive policies for the same command, and the
 * reconcile audit uses hashable anti-joins.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

export async function runHardeningChecks() {
  const sql = read('supabase/migrations/20261218000000_backend_hardening.sql');
  assert.equal(read('supabase/schema.sql').includes(sql.trim()), true, 'schema.sql must contain the backend_hardening migration verbatim');
  const code = sql.replace(/^--.*$/gm, '');
  assert.match(code, /p\.prorettype = 'trigger'::regtype/);
  assert.match(code, /REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated/);
  assert.equal(code.replace(/\(SELECT auth\.uid\(\)\)/g, '').includes('auth.uid()'), false, 'auth.uid() is always wrapped in a SELECT');
  assert.equal(/FOR ALL/i.test(code), false, 'no FOR ALL policy that overlaps SELECT');
  for (const t of ['department_playbooks', 'department_resources']) {
    for (const cmd of ['INSERT', 'UPDATE', 'DELETE']) {
      assert.match(code, new RegExp(`ON public\\.${t}\\s+FOR ${cmd} TO authenticated`), `${t} has a ${cmd} policy`);
    }
  }
  const indexes = [...code.matchAll(/CREATE INDEX IF NOT EXISTS (\w+) ON public\.(\w+) \((\w+)\)/g)];
  assert.equal(indexes.length, 22, 'one covering index per previously unindexed foreign key');
  assert.equal(/\b(DELETE FROM|TRUNCATE|DROP TABLE|DROP INDEX)\b/i.test(code), false, 'hardening changes no data and drops no index');

  const audit = read('supabase/migrations/20261218001000_fast_reconcile_audit.sql');
  assert.equal(read('supabase/schema.sql').includes(audit.trim()), true, 'schema.sql must contain the fast_reconcile_audit migration verbatim');
  const auditCode = audit.replace(/^\s*--.*$/gm, '');
  assert.equal(/NOT EXISTS\s*\([^()]*\bOR\b/.test(auditCode), false, 'no NOT EXISTS over OR-ed keys (forces a nested loop)');
  assert.equal((auditCode.match(/NOT EXISTS/g) || []).length, 6, 'one anti-join per key');
  assert.match(auditCode, /SET search_path = ''/);
  assert.match(auditCode, /ORDER BY u\.created_at ASC, u\.id/);
  assert.match(auditCode, /GRANT EXECUTE ON FUNCTION public\.run_corpus_storage_and_index_audit\(\) TO service_role;/);
  assert.equal(/TO (anon|authenticated)/.test(auditCode), false, 'the audit stays service-only');

  // list_non_canonical_storage_uploads writes the canonical path inline (the
  // helper is not inlinable); the inline formula must match the helper's.
  const scan = read('supabase/migrations/20261218002000_fast_canonical_scan.sql');
  assert.equal(read('supabase/schema.sql').includes(scan.trim()), true, 'schema.sql must contain the fast_canonical_scan migration verbatim');
  const scanCode = scan.replace(/^\s*--.*$/gm, '');
  assert.equal(scanCode.includes('canonical_corpus_storage_path('), false, 'no per-row helper call in the scan');
  assert.equal((scanCode.match(/CASE WHEN length\(u\.corpus_seq::TEXT\) >= 6 THEN u\.corpus_seq::TEXT\s+ELSE lpad\(u\.corpus_seq::TEXT, 6, '0'\) END \|\| '\.zip'\)/g) || []).length, 2);
  assert.match(scanCode, /SET search_path = ''/);
  assert.equal(/TO (anon|authenticated)/.test(scanCode), false, 'the scan stays service-only');
  const helper = read('supabase/schema.sql');
  assert.match(helper, /WHEN length\(p_seq::text\) >= 6 THEN 'corpus_' \|\| p_seq::text \|\| '\.zip'\s+ELSE 'corpus_' \|\| lpad\(p_seq::text, 6, '0'\) \|\| '\.zip'/, 'helper formula unchanged (inline copy depends on it)');
  const fmt = (seq) => (String(seq).length >= 6 ? String(seq) : String(seq).padStart(6, '0'));
  assert.equal(`corpus_${fmt(42)}.zip`, 'corpus_000042.zip');
  assert.equal(`corpus_${fmt(1234567)}.zip`, 'corpus_1234567.zip');

  // index_status follows corpus_case_hashes, not the frozen legacy V21 index.
  const idx = read('supabase/migrations/20261218003000_case_hash_index_audit.sql');
  assert.equal(read('supabase/schema.sql').includes(idx.trim()), true, 'schema.sql must contain the case_hash_index_audit migration verbatim');
  const idxCode = idx.replace(/^\s*--.*$/gm, '');
  const unindexed = idxCode.slice(idxCode.indexOf('SELECT COALESCE(ARRAY('), idxCode.indexOf('INTO v_unindexed_batches'));
  assert.match(unindexed, /NOT EXISTS \(SELECT 1 FROM public\.corpus_case_hashes h WHERE h\.upload_id = u\.id\)/);
  assert.equal(unindexed.includes('corpus_index_batches'), false, 'unindexed no longer reads the legacy index');
  assert.match(idxCode, /INTO v_removed_batches/, 'legacy rows whose upload is gone still count as drift');
  assert.match(idxCode, /jsonb_array_length\(v_missing_from_storage\) > 0 THEN 'partial'/);
  assert.match(idxCode, /SET search_path = ''/);
  assert.equal(/TO (anon|authenticated)/.test(idxCode), false);
}
