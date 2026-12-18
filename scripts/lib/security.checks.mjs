/**
 * Checks for the security hardening: no corpus function is callable signed-out,
 * every CLI/API key expires (admin 90 days, upload-only 365 days) and expired
 * keys are refused and not counted. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');
const schema = () => read('supabase/schema.sql');

function migration(name) {
  const sql = read(`supabase/migrations/${name}`);
  assert.equal(schema().includes(sql.trim()), true, `schema.sql must contain ${name} verbatim`);
  return sql.replace(/^\s*--.*$/gm, '');
}

export async function runSecurityChecks(tempRoot) {
  const anon = migration('20261218015000_revoke_anon_corpus_functions.sql');
  for (const fn of [
    'canonical_corpus_storage_path', 'format_corpus_serial_filename', 'get_corpus_oversight_summary',
    'list_corpus_upload_ids', 'list_corpus_uploads_page', 'matches_corpus_status_filter',
  ]) {
    assert.match(anon, new RegExp(`REVOKE EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon;`), `${fn} is closed to anon`);
    assert.match(anon, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO authenticated, service_role;`), `${fn} stays open after sign-in`);
  }

  const expiry = migration('20261218016000_cli_key_expiry.sql');
  assert.match(expiry, /WHEN NEW\.scope = 'upload' THEN INTERVAL '365 days' ELSE INTERVAL '90 days'/);
  assert.match(expiry, /IF NEW\.expires_at IS NULL OR NEW\.expires_at > v_cap THEN/);
  assert.match(expiry, /BEFORE INSERT OR UPDATE OF expires_at, scope, created_at ON public\.cli_api_keys/);
  assert.ok(expiry.indexOf('UPDATE public.cli_api_keys') < expiry.indexOf('CREATE TRIGGER'), 'backfill runs before the cap trigger');
  for (const f of ['supabase/functions/corpus-upload/caller_auth.ts', 'supabase/functions/corpus-api/index.ts', 'supabase/functions/corpus-cli/index.ts']) {
    assert.match(read(f), /expires_at && new Date\(\w+\.expires_at\)\.getTime\(\) < Date\.now\(\)/, `${f} refuses expired keys`);
  }
  assert.match(read('supabase/functions/corpus-upload/cli_keys_handler.ts'), /!\(k\.expires_at && new Date\(k\.expires_at\)\.getTime\(\) <= now\)/, 'expired keys do not count toward the contributor cap');

  const out = path.join(tempRoot, 'cliModel.mjs');
  await esbuild({ entryPoints: [path.resolve('src/features/cli/cli.model.ts')], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  const m = await import(pathToFileURL(out).href);
  const now = Date.parse('2026-12-18T00:00:00Z');
  const day = 86_400_000;
  const iso = (ms) => new Date(ms).toISOString();
  assert.equal(m.isKeyExpired({ expires_at: iso(now - 1) }, now), true);
  assert.equal(m.isKeyExpired({ expires_at: iso(now + day) }, now), false);
  assert.equal(m.isKeyExpired({ expires_at: null }, now), false);
  assert.equal(m.describeExpiry(iso(now + 5 * day), now), 'Expires in 5 days');
  assert.equal(m.describeExpiry(iso(now + day), now), 'Expires tomorrow');
  assert.match(m.describeExpiry(iso(now + 90 * day), now), /^Expires [A-Z]/);
  assert.match(m.describeExpiry(iso(now - day), now), /^Expired /);
  assert.equal(m.describeExpiry(null, now), null);
  const keys = [
    { is_active: true, expires_at: iso(now + day) },
    { is_active: true, expires_at: iso(now - day) },
    { is_active: false, expires_at: iso(now + day) },
  ];
  assert.equal(m.activeKeyCount(keys, now), 1, 'expired and revoked keys are not active');
}
