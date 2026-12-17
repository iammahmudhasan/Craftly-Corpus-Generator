/**
 * Checks for the nightly database backup: the read-only backup role, the
 * workflow wiring, and the script's safety rules (encrypt before upload,
 * restore test, retention limited to dated backup keys). Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

export async function runBackupChecks() {
  const sql = read('supabase/migrations/20261217235000_backup_role.sql');
  assert.equal(read('supabase/schema.sql').includes(sql.trim()), true, 'schema.sql must contain the backup_role migration verbatim');
  const code = sql.replace(/^--.*$/gm, '');
  assert.match(code, /GRANT pg_read_all_data TO craftly_backup;/);
  assert.match(code, /ALTER ROLE craftly_backup SET default_transaction_read_only = on;/);
  assert.equal(/GRANT\s+(INSERT|UPDATE|DELETE|ALL|pg_write_all_data)/i.test(code), false, 'the backup role gets no write grant');
  assert.equal(/PASSWORD\s+'/i.test(code), false, 'no literal password in the migration');
  assert.match(code, /EXECUTE format\('ALTER ROLE craftly_backup WITH LOGIN PASSWORD %L', v_password\)/);

  const wf = read('.github/workflows/db-backup.yml');
  for (const s of ['BACKUP_DB_URL', 'BACKUP_PASSPHRASE', 'R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']) {
    assert.match(wf, new RegExp(`${s}: \\$\\{\\{ secrets\\.${s} \\}\\}`), `workflow passes ${s} from secrets`);
  }
  assert.match(wf, /permissions:\n {2}contents: read/);
  assert.match(wf, /image: postgres:17/);
  assert.match(wf, /RESTORE_TEST_URL:/, 'every run restores the dump before upload');
  assert.match(wf, /postgresql-client-17/);
  assert.match(wf, /run: scripts\/db-backup\.sh/);

  const sh = read('scripts/db-backup.sh');
  assert.match(sh, /^set -euo pipefail$/m);
  assert.match(sh, /SCHEMAS=\(public private auth storage cron supabase_migrations\)/);
  assert.equal(/SCHEMAS=\([^)]*vault/.test(sh), false, 'vault is never dumped');
  assert.match(sh, /--symmetric --cipher-algo AES256/);
  const uploads = [...sh.matchAll(/^\s*upload "([^"]+)"/gm)].map((m) => m[1]);
  assert.ok(uploads.length >= 2 && uploads.every((u) => u === '$ENC' || u === '$ENC.sha256'), 'only the encrypted dump and its checksum are uploaded');
  assert.ok(sh.indexOf('rm -f "$DUMP"') < sh.indexOf('== Upload to R2'), 'plaintext dump is removed before upload');
  assert.ok(sh.indexOf('== Restore test') < sh.indexOf('== Encrypt'), 'restore test runs before upload');
  assert.match(sh, /\^db-backups\/\(daily\|weekly\)\/craftly-\(\[0-9\]\{4\}-\[0-9\]\{2\}-\[0-9\]\{2\}\)\\\.dump\\\.gpg\(\\\.sha256\)\?\$/, 'retention deletes only dated backup keys');
  assert.equal((sh.match(/delete-object/g) || []).length, 1, 'one delete site, inside the guarded retention loop');

  // Permanent copies: label validated, kept outside the pruned folders, passed via env (no inline input).
  assert.match(wf, /archive_label:/);
  assert.match(wf, /ARCHIVE_LABEL: \$\{\{ inputs\.archive_label \}\}/);
  assert.equal(/run:[^\n]*inputs\./.test(wf), false, 'inputs are never interpolated into a run script');
  assert.match(sh, /\[\[ "\$ARCHIVE_LABEL" =~ \^\[a-z0-9\]\[a-z0-9-\]\{2,39\}\$ \]\]/);
  assert.match(sh, /ARCHIVE_KEY="\$PREFIX\/archive\/craftly-\$STAMP-\$ARCHIVE_LABEL\.dump\.gpg"/);
  assert.ok(sh.indexOf('ARCHIVE_KEY="$PREFIX/archive/') < sh.indexOf('== Retention'), 'archive upload happens before retention');
  for (const t of ['public.corpus_index_cases', 'public.corpus_role_targets']) {
    assert.equal(sh.includes(t), true, `restore test counts ${t}`);
  }
}
