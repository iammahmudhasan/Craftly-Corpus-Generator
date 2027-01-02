#!/usr/bin/env bash
# Database backup, every third night: pg_dump -> test restore -> encrypt -> Cloudflare R2.
# Run by .github/workflows/db-backup.yml. See docs/runbooks/db-backup.md.
#
# Required environment:
#   BACKUP_DB_URL         session-pooler URL of the read-only craftly_backup role
#   BACKUP_PASSPHRASE     symmetric passphrase for gpg (keep a copy outside GitHub)
#   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
# Optional:
#   RESTORE_TEST_URL      empty PostgreSQL 17 database for the restore test
#   KEEP_DAILY (14), KEEP_WEEKLY (8)
#   R2_ENDPOINT           override of https://<account>.r2.cloudflarestorage.com (tests)
#   MIN_DUMP_BYTES        smallest acceptable dump (1000000; tests lower it)
#   ARCHIVE_LABEL         also keep this dump forever under db-backups/archive/
#                         (lowercase letters, digits and dashes; set by hand-run input)
set -euo pipefail

for name in BACKUP_DB_URL BACKUP_PASSPHRASE R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_BUCKET; do
  if [ -z "${!name:-}" ]; then
    echo "::error::Missing secret or variable: $name (see docs/runbooks/db-backup.md)"
    exit 1
  fi
done
ARCHIVE_LABEL="${ARCHIVE_LABEL:-}"
if [ -n "$ARCHIVE_LABEL" ] && ! [[ "$ARCHIVE_LABEL" =~ ^[a-z0-9][a-z0-9-]{2,39}$ ]]; then
  echo "::error::ARCHIVE_LABEL must be 3-40 lowercase letters, digits or dashes."
  exit 1
fi
if [ "${#BACKUP_PASSPHRASE}" -lt 20 ]; then
  echo "::error::BACKUP_PASSPHRASE must be at least 20 characters."
  exit 1
fi

KEEP_DAILY="${KEEP_DAILY:-14}"
KEEP_WEEKLY="${KEEP_WEEKLY:-8}"
PREFIX="db-backups"
STAMP="$(date -u +%Y-%m-%d)"
WORK="${RUNNER_TEMP:-/tmp}/craftly-backup"
DUMP="$WORK/craftly-$STAMP.dump"
ENC="$DUMP.gpg"
SCHEMAS=(public private auth storage cron supabase_migrations)
CHECK_TABLES=(public.corpus_uploads public.profiles public.corpus_r2_objects public.case_reviews auth.users
  public.corpus_index_cases public.corpus_role_targets)
mkdir -p "$WORK"

export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
export AWS_DEFAULT_REGION=auto
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
R2=(aws s3api --endpoint-url "${R2_ENDPOINT:-https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com}")

count_rows() { # url table
  psql "$1" -X -A -t -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM $2" 2>/dev/null || echo "missing"
}

echo "== Row counts before the dump"
declare -A BEFORE
for t in "${CHECK_TABLES[@]}"; do
  BEFORE[$t]="$(count_rows "$BACKUP_DB_URL" "$t")"
  echo "$t: ${BEFORE[$t]}"
done

echo "== pg_dump"
schema_args=()
for s in "${SCHEMAS[@]}"; do schema_args+=("--schema=$s"); done
pg_dump --dbname="$BACKUP_DB_URL" --format=custom --compress=9 --no-password \
  "${schema_args[@]}" --file="$DUMP"
DUMP_BYTES="$(stat -c %s "$DUMP")"
echo "dump size: $DUMP_BYTES bytes"
if [ "$DUMP_BYTES" -lt "${MIN_DUMP_BYTES:-1000000}" ]; then
  echo "::error::Dump is suspiciously small ($DUMP_BYTES bytes)."
  exit 1
fi
pg_restore --list "$DUMP" > "$WORK/toc.txt"
for t in "${CHECK_TABLES[@]}"; do
  if ! grep -q "TABLE DATA ${t%%.*} ${t#*.} " "$WORK/toc.txt"; then
    echo "::error::Dump has no data for $t."
    exit 1
  fi
done

if [ -n "${RESTORE_TEST_URL:-}" ]; then
  echo "== Restore test"
  psql "$RESTORE_TEST_URL" -X -q -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator','supabase_admin',
    'supabase_auth_admin','supabase_storage_admin','dashboard_user','pgbouncer','craftly_backup'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I NOLOGIN', r); END IF;
  END LOOP;
END $$;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
SQL
  # Supabase-only extensions (pg_cron, pg_net, vault) are absent in plain PostgreSQL,
  # so some objects fail here by design; the table data checked below must arrive.
  pg_restore --dbname="$RESTORE_TEST_URL" --no-owner --no-privileges --jobs=2 "$DUMP" \
    > "$WORK/restore.log" 2>&1 || true
  RESTORE_ERRORS="$(grep -c '^pg_restore: error' "$WORK/restore.log" || true)"
  echo "restore errors (expected for Supabase-only extensions): $RESTORE_ERRORS"
  for t in "${CHECK_TABLES[@]}"; do
    got="$(count_rows "$RESTORE_TEST_URL" "$t")"
    want="${BEFORE[$t]}"
    echo "$t: source $want, restored $got"
    if [ "$got" = "missing" ] || [ "$want" = "missing" ]; then
      echo "::error::$t did not restore."
      grep -m 20 "$t\|${t#*.}" "$WORK/restore.log" || true
      exit 1
    fi
    tolerance=$(( want / 100 > 5 ? want / 100 : 5 ))
    diff=$(( got > want ? got - want : want - got ))
    if [ "$diff" -gt "$tolerance" ]; then
      echo "::error::$t restored $got rows, source had $want."
      exit 1
    fi
  done
fi

echo "== Encrypt"
gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3 \
  --symmetric --cipher-algo AES256 --output "$ENC" "$DUMP" 3<<<"$BACKUP_PASSPHRASE"
ENC_BYTES="$(stat -c %s "$ENC")"
SHA="$(sha256sum "$ENC" | cut -d' ' -f1)"
echo "$SHA  craftly-$STAMP.dump.gpg" > "$ENC.sha256"
rm -f "$DUMP"

upload() { # local key
  "${R2[@]}" put-object --bucket "$R2_BUCKET" --key "$2" --body "$1" --content-type application/octet-stream > /dev/null
  local remote
  remote="$("${R2[@]}" head-object --bucket "$R2_BUCKET" --key "$2" --query ContentLength --output text)"
  if [ "$remote" != "$(stat -c %s "$1")" ]; then
    echo "::error::R2 holds $remote bytes for $2, expected $(stat -c %s "$1")."
    exit 1
  fi
}

echo "== Upload to R2"
DAILY_KEY="$PREFIX/daily/craftly-$STAMP.dump.gpg"
upload "$ENC" "$DAILY_KEY"
upload "$ENC.sha256" "$DAILY_KEY.sha256"
# Backups run every third night, so a fixed weekday would be missed most weeks. The weekly folder gets a
# copy whenever its newest one is six days old or more.
NEWEST_WEEKLY="$("${R2[@]}" list-objects-v2 --bucket "$R2_BUCKET" --prefix "$PREFIX/weekly/" --query 'Contents[].Key' --output text \
  | tr '\t' '\n' | sed -nE 's#^db-backups/weekly/craftly-([0-9]{4}-[0-9]{2}-[0-9]{2})\.dump\.gpg$#\1#p' | sort | tail -n 1)"
if [ -z "$NEWEST_WEEKLY" ] || ! [[ "$NEWEST_WEEKLY" > "$(date -u -d '-6 days' +%Y-%m-%d)" ]]; then
  WEEKLY_KEY="$PREFIX/weekly/craftly-$STAMP.dump.gpg"
  upload "$ENC" "$WEEKLY_KEY"
  upload "$ENC.sha256" "$WEEKLY_KEY.sha256"
fi
ARCHIVE_KEY=""
if [ -n "$ARCHIVE_LABEL" ]; then
  # Retention below only ever deletes daily/ and weekly/ keys, so this copy stays.
  ARCHIVE_KEY="$PREFIX/archive/craftly-$STAMP-$ARCHIVE_LABEL.dump.gpg"
  upload "$ENC" "$ARCHIVE_KEY"
  upload "$ENC.sha256" "$ARCHIVE_KEY.sha256"
fi

echo "== Retention"
prune() { # folder keep_days
  local cutoff
  cutoff="$(date -u -d "-$2 days" +%Y-%m-%d)"
  "${R2[@]}" list-objects-v2 --bucket "$R2_BUCKET" --prefix "$PREFIX/$1/" --query 'Contents[].Key' --output text \
    | tr '\t' '\n' | while read -r key; do
      # Only backup objects of this folder, named by date, are ever deleted.
      if [[ "$key" =~ ^db-backups/(daily|weekly)/craftly-([0-9]{4}-[0-9]{2}-[0-9]{2})\.dump\.gpg(\.sha256)?$ ]] \
         && [ "${BASH_REMATCH[1]}" = "$1" ] && [[ "${BASH_REMATCH[2]}" < "$cutoff" ]]; then
        echo "delete $key"
        "${R2[@]}" delete-object --bucket "$R2_BUCKET" --key "$key" > /dev/null
      fi
    done
}
prune daily "$KEEP_DAILY"
prune weekly "$(( KEEP_WEEKLY * 7 ))"

{
  echo "### Database backup $STAMP"
  echo "- Encrypted dump: \`$DAILY_KEY\` ($ENC_BYTES bytes)"
  echo "- SHA-256: \`$SHA\`"
  if [ -n "$ARCHIVE_KEY" ]; then echo "- Permanent copy: \`$ARCHIVE_KEY\`"; fi
  if [ -n "${RESTORE_TEST_URL:-}" ]; then echo "- Restore test: passed (${RESTORE_ERRORS} expected extension errors)"; else echo "- Restore test: skipped"; fi
  for t in "${CHECK_TABLES[@]}"; do echo "- $t: ${BEFORE[$t]} rows"; done
} >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"
echo "Backup complete."
