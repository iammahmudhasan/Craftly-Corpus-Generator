#!/usr/bin/env bash
# 5,000 members with a year of work, and 10 connections (what the API holds) reading as fast as they
# can: opening the workspace, chat and notifications. Fails when a read is slow, which is how a
# rule that runs once per row shows up. Needs a running up.sh database.
#   scripts/local-staging/workspace-load.sh [dir] [seconds]
set -euo pipefail
cd "$(dirname "$0")"
DIR="${1:?database directory of up.sh}"; SECONDS_RUN="${2:-15}"; PORT="${STAGING_PORT:-5499}"
MAX_MS="${MAX_MS:-150}" # average for one statement with 10 at once
sql() { psql -h "$DIR" -p "$PORT" -U postgres -qAt -v ON_ERROR_STOP=1 "$@"; }
[ "$(sql -c "SELECT count(*) FROM auth.users WHERE email LIKE 'load%@example.com'")" -ge 5000 ] || sql -f workspace-seed.sql > /dev/null
SCRIPT="$(mktemp)"; OUT="$(mktemp)"; trap 'rm -f "$SCRIPT" "$OUT"' EXIT
cat > "$SCRIPT" <<'SQL'
\set n random(1, 4900)
BEGIN;
SELECT set_config('request.jwt.claims', format('{"sub":"00000000-0000-4000-8000-%s","role":"authenticated","aal":"aal2"}', lpad((:n)::text, 12, '0')), true), set_config('app.me', '00000000-0000-4000-8000-' || lpad((:n)::text, 12, '0'), true);
SET LOCAL ROLE authenticated;
SELECT count(*) FROM (SELECT * FROM public.work_tasks WHERE submitted_by = current_setting('app.me')::uuid ORDER BY created_at DESC LIMIT 120) x;
SELECT count(*) FROM (SELECT * FROM public.work_attendance WHERE user_id = current_setting('app.me')::uuid ORDER BY attendance_date DESC LIMIT 120) x;
SELECT count(*) FROM (SELECT * FROM public.work_leave_requests ORDER BY created_at DESC LIMIT 80) x;
SELECT count(*) FROM public.my_upload_days('Asia/Dhaka');
SELECT public.my_unread_notification_count();
SELECT public.my_conduct();
SELECT public.my_position();
SELECT length(public.my_chat_units()::text);
SELECT length(public.department_overview('Asia/Dhaka')::text);
SELECT length(public.workspace_today('Asia/Dhaka')::text);
SELECT CASE WHEN :n BETWEEN 2 AND 1500 THEN length(public.department_people('marketing', '', 'Asia/Dhaka', 0)::text) END;
SELECT count(*) FROM (SELECT * FROM public.unit_chat_messages WHERE unit_key = 'org:dept:marketing:male' ORDER BY created_at DESC LIMIT 200) x;
SELECT length(public.my_chat_list()::text);
SELECT public.my_unread_chat_count();
SELECT CASE WHEN :n BETWEEN 3 AND 1500 AND :n % 3 > 0 THEN length(public.chat_keyring('org:dept:marketing:male', ARRAY(SELECT md5('org:dept:marketing:male' || s)::uuid FROM generate_series(1, 51) s))::text) END;
SELECT length(public.chat_keys_wanted()::text);
SELECT length(public.my_calls()::text);
SELECT count(*) FROM (SELECT * FROM public.unit_chat_messages WHERE unit_key = 'chat:00000000-0000-4000-9000-' || lpad((:n % 1000 + 1)::text, 12, '0') ORDER BY created_at DESC LIMIT 200) x;
SELECT CASE WHEN :n <= 2 THEN length(public.chat_find_people('Member 12')::text) END;
SELECT public.mark_unit_chat_seen('org:dept:marketing:male');
COMMIT;
SQL
pgbench -h "$DIR" -p "$PORT" -U postgres -n -r -c 10 -j 2 -T "$SECONDS_RUN" -f "$SCRIPT" postgres > "$OUT" 2>&1 || { cat "$OUT"; exit 1; }
grep -E "tps|latency average|failed" "$OUT"
awk -v max="$MAX_MS" '/^ +[0-9.]+ +[0-9]+ +(SELECT|SET|BEGIN|COMMIT)/ { printf "%9.1f ms  %s\n", $1, substr($0, index($0,$3), 110); if ($1 > max) bad = 1; seen++ } END { if (!seen) { print "no timings read"; exit 1 } if (bad) { print "a read is slower than " max " ms"; exit 1 } }' "$OUT"
