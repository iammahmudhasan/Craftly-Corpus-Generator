#!/usr/bin/env bash
# A throwaway local copy of the production database: PostgreSQL + the Supabase stand-ins +
# supabase/schema.sql. It never connects to production. CI runs it on every push (job "schema").
#   scripts/local-staging/up.sh [dir]     start it (default ./.local/staging, port 5499)
#   scripts/local-staging/up.sh --stop [dir]
set -euo pipefail
cd "$(dirname "$0")/../.."
STOP=0; [ "${1:-}" = "--stop" ] && { STOP=1; shift; }
DIR="${1:-$PWD/.local/staging}"; PORT="${STAGING_PORT:-5499}"
BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}"
if [ "$(id -u)" = 0 ]; then echo "PostgreSQL does not run as root: run this as another user." >&2; exit 2; fi
if [ "$STOP" = 1 ]; then "$BIN/pg_ctl" -D "$DIR/data" -m fast stop; exit 0; fi
[ -e "$DIR/data" ] && { echo "$DIR/data exists: stop it and remove it first." >&2; exit 2; }
mkdir -p "$DIR"
"$BIN/initdb" -D "$DIR/data" -U postgres --auth=trust > /dev/null
# Same settings as production (free compute), so timings under load are comparable.
"$BIN/pg_ctl" -D "$DIR/data" -l "$DIR/log" -w start -o "-p $PORT -k $DIR -c listen_addresses='' -c shared_buffers=224MB -c max_connections=60 -c work_mem=2184kB -c effective_cache_size=384MB -c random_page_cost=1.1 -c max_parallel_workers=2" > /dev/null
run() { psql -h "$DIR" -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1 "$@"; }
run -f scripts/local-staging/supabase-stub.sql > /dev/null
# pg_net and pg_cron are stood in for above.
sed -E 's/^CREATE EXTENSION IF NOT EXISTS (pg_net|pg_cron)\b.*$//' supabase/schema.sql > "$DIR/schema.sql"
run -f "$DIR/schema.sql" > "$DIR/schema.out" 2>&1 || { grep -m5 -A3 ERROR "$DIR/schema.out" >&2; exit 1; }
# The newest migration must be safe to run a second time (it may be retried on production).
NEWEST="$(ls supabase/migrations/*.sql | sort | tail -1)"
run -f "$NEWEST" > /dev/null
echo "Local staging is up: psql -h $DIR -p $PORT -U postgres   (schema loaded, $(basename "$NEWEST") re-applied)"
