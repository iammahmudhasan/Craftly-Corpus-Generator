/**
 * Checks for the database backup: the read-only backup role, the
 * workflow wiring, and the script's safety rules (encrypt before upload,
 * restore test, retention limited to dated backup keys, when a weekly copy is made). Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

const TABLES = ['public.corpus_uploads', 'public.profiles', 'public.corpus_r2_objects', 'public.case_reviews', 'auth.users',
  'public.corpus_index_cases', 'public.corpus_role_targets'];

/** Stand-ins for the programs the script calls. `aws` keeps its objects as files under $STORE. */
const STUBS = {
  psql: 'echo 7',
  pg_dump: 'for a in "$@"; do case "$a" in --file=*) echo dump > "${a#--file=}";; esac; done',
  pg_restore: TABLES.map((t) => `echo "1; 0 1 TABLE DATA ${t.replace('.', ' ')} owner"`).join('\n'),
  gpg: 'while [ $# -gt 0 ]; do [ "$1" = --output ] && out="$2"; shift; done; echo locked > "$out"',
  aws: `shift 3; op="$1"; shift
while [ $# -gt 0 ]; do case "$1" in --key) key="$2";; --body) body="$2";; --prefix) prefix="$2";; esac; shift; done
case "$op" in
  put-object) mkdir -p "$(dirname "$STORE/$key")"; cp "$body" "$STORE/$key";;
  head-object) stat -c %s "$STORE/$key";;
  delete-object) rm "$STORE/$key";;
  list-objects-v2) keys="$(cd "$STORE" && find . -type f -path "./$prefix*" | cut -c3- | paste -sd '\\t')"; echo "\${keys:-None}";;
esac`,
};

const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

/** Runs the real script against the stand-ins; returns the dates left in `folder`. */
function backupDates(existing, folder) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craftly-backup-check-'));
  try {
    const bin = path.join(dir, 'bin');
    const store = path.join(dir, 'store');
    fs.mkdirSync(bin);
    for (const [name, body] of Object.entries(STUBS)) fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
    for (const key of ['db-backups/none', ...existing]) {
      fs.mkdirSync(path.dirname(path.join(store, key)), { recursive: true });
      fs.writeFileSync(path.join(store, key), 'old');
    }
    const run = spawnSync('bash', ['scripts/db-backup.sh'], {
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH}`, STORE: store, RUNNER_TEMP: dir, GITHUB_STEP_SUMMARY: path.join(dir, 'summary.md'), MIN_DUMP_BYTES: '1', BACKUP_DB_URL: 'stand-in',
        BACKUP_PASSPHRASE: 'stand-in passphrase, never used', R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'b', R2_SECRET_ACCESS_KEY: 'c', R2_BUCKET: 'd',
      },
    });
    assert.equal(run.status, 0, `the backup script finishes: ${run.stdout}${run.stderr}`);
    const made = path.join(store, 'db-backups', folder);
    return fs.existsSync(made) ? fs.readdirSync(made).filter((f) => f.endsWith('.gpg')).map((f) => f.slice(8, 18)).sort() : [];
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function runScriptChecks() {
  const key = (folder, days) => `db-backups/${folder}/craftly-${daysAgo(days)}.dump.gpg`;
  const today = daysAgo(0);
  assert.deepEqual(backupDates([], 'weekly'), [today], 'the first backup is also a weekly copy');
  assert.deepEqual(backupDates([key('weekly', 3)], 'weekly'), [daysAgo(3)], 'no second weekly copy after three days');
  assert.deepEqual(backupDates([key('weekly', 40), key('weekly', 6)], 'weekly'), [daysAgo(40), daysAgo(6), today], 'a weekly copy after six days, on any weekday');
  assert.deepEqual(backupDates([key('daily', 15), key('daily', 12)], 'daily'), [daysAgo(12), today], 'retention still goes by age');
}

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

  // The script needs GNU date and stat, as on the runner.
  if (process.platform === 'linux') runScriptChecks();
}
