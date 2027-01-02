# Runbook — database backup

`.github/workflows/db-backup.yml` runs `scripts/db-backup.sh` every third night at 02:41
Dhaka time (20:41 UTC on days 1, 4, 7 ... 31 of the month); GitHub often starts it some hours late. You can also
start it from the **Actions** tab ("Run workflow").

Why not every night: `pg_dump` sends the whole database out of Supabase, uncompressed, and that counts toward the
plan's egress (5 GB a month on the free plan, passed in December 2026). The price is that up to three days of
database changes can be lost. The archives themselves are in R2 within a minute of their upload. Before a risky
change, run the workflow by hand.

Each run:

1. counts the rows of key tables (`public.corpus_uploads`, `public.profiles`,
   `public.corpus_r2_objects`, `public.case_reviews`, `auth.users`);
2. runs `pg_dump` (custom format, compressed) of the schemas `public`, `private`, `auth`,
   `storage`, `cron` and `supabase_migrations`. `vault`, `net`, `realtime` and `graphql` are left
   out;
3. **restores the dump into an empty PostgreSQL 17** and fails unless every key table comes back
   with its row count. Objects that need Supabase-only extensions such as pg_cron are expected to
   fail in this test database;
4. encrypts the dump with GPG (AES-256), using `BACKUP_PASSPHRASE`. Only the encrypted file
   leaves the runner;
5. uploads it, with a `.sha256` file, to `db-backups/daily/craftly-YYYY-MM-DD.dump.gpg` in the R2
   bucket, then checks the stored size. When the newest copy in `db-backups/weekly/` is six days
   old or more, it also uploads one there;
6. deletes daily backups older than 14 days and weekly backups older than 8 weeks. Only keys of
   the form `db-backups/(daily|weekly)/craftly-<date>.dump.gpg[.sha256]` are ever deleted.

GitHub emails the repository owner when a scheduled run fails. The ops health watchdog also alerts when the newest
backup is more than three days old at noon UTC (`BACKUP_EVERY_DAYS` in `supabase/functions/prompt-push/health.ts`).

## One-time setup

The database login is `craftly_backup`, created by the `backup_role` migration. It can read every
table and can write nothing. Its random password is kept in vault.

1. In the Supabase SQL editor, run the query below and copy the 48-character result:

   ```sql
   select decrypted_secret from vault.decrypted_secrets where name = 'backup_role_password';
   ```

2. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret** and add:

   | Name | Value |
   | --- | --- |
   | `BACKUP_DB_URL` | `postgresql://craftly_backup.vtvxsofkpbtreuzprfxg:<password>@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require` |
   | `BACKUP_PASSPHRASE` | a new random passphrase, at least 20 characters |
   | `R2_ACCOUNT_ID` | the Cloudflare account ID |
   | `R2_ACCESS_KEY_ID` | the R2 token's Access Key ID |
   | `R2_SECRET_ACCESS_KEY` | the R2 token's Secret Access Key |

   `BACKUP_DB_URL` uses the **session pooler** (port 5432). GitHub's runners have no IPv6, so they
   cannot reach the direct database host.

3. **Store `BACKUP_PASSPHRASE` in a password manager as well.** GitHub never shows a secret again.
   Without the passphrase, no backup can be opened.

4. Start the workflow once by hand (**Actions → Database backup → Run workflow**). Then
   check the run summary and that the file appears in R2.

## Permanent copies

Daily copies are kept 14 days and weekly copies 8 weeks. To keep one backup for good (for
example before removing old data), run the workflow by hand and fill in **archive_label**
(3–40 lowercase letters, digits or dashes, e.g. `legacy-v21`). The run summary then lists
`db-backups/archive/craftly-YYYY-MM-DD-<label>.dump.gpg`. Retention only ever deletes
`daily/` and `weekly/` keys, so archive copies stay until you delete them in the Cloudflare
dashboard. They restore exactly like a daily copy.

## Restoring

Most often you need a few rows back, such as an accidentally deleted upload or lost reviews. Do
**not** restore over the live database for that.

```bash
# 1. Download db-backups/daily/craftly-YYYY-MM-DD.dump.gpg and its .sha256 from the R2 bucket
#    (Cloudflare dashboard → R2 → craftly-corpus-archives), then check it:
sha256sum -c craftly-YYYY-MM-DD.dump.gpg.sha256

# 2. Decrypt (asks for BACKUP_PASSPHRASE):
gpg --output craftly.dump --decrypt craftly-YYYY-MM-DD.dump.gpg

# 3. See what is inside:
pg_restore --list craftly.dump | less

# 4. Restore into a scratch PostgreSQL 17 (local or a new project), as the restore test does:
createdb craftly_restore
pg_restore --dbname=craftly_restore --no-owner --no-privileges craftly.dump
```

Then copy the rows you need back into the live tables with SQL. Read the copied rows first.
Live triggers (serials, storage checks, case hashes) run on insert.

For a full disaster recovery into a new Supabase project:

1. Restore `public`, `private` and `supabase_migrations` with `--no-owner`.
2. Load `auth` and `storage` with `--data-only`, because the new project already has those tables.
3. Re-create the vault secrets: `staged_recovery_secret` (migration `durable_upload_intake`), the
   Web Push keys and `backup_role_password`.
4. Re-run the `schedule_*` functions.
5. Put the check of the second sign-in step back in front of every request; a dump does not hold it (ADR 0072):
   `ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.check_session'; NOTIFY pgrst, 'reload config';`

The archives are already in R2 and their keys do not change.

## Changing or stopping

- New R2 keys: update `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` here, and in the Supabase Edge
  Function secrets.
- New database password:
  1. `ALTER ROLE craftly_backup PASSWORD '<new>'`;
  2. update the vault secret;
  3. update `BACKUP_DB_URL`.
- Schedule: change the `cron` line in the workflow and `BACKUP_EVERY_DAYS` together; a check compares them.
- Retention: set `KEEP_DAILY` or `KEEP_WEEKLY` in the workflow's `env`.
- Stop: disable the workflow in the Actions tab. Existing backups stay in R2.
