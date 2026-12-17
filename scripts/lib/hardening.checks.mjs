/**
 * Checks for the backend hardening migration: trigger functions are not
 * callable as RPCs, RLS policies evaluate auth helpers once per statement,
 * and no table keeps two permissive policies for the same command.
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
}
