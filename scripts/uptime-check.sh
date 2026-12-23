#!/usr/bin/env bash
# Is the site up, and does the database answer? Run by .github/workflows/uptime.yml.
# The health alerts on admin phones are sent from inside the database, so they stay silent when
# it is down (22 December, 01:36 UTC). An unknown CLI key makes corpus-upload look it up:
# 401 "Unauthorized or revoked" means the database answered; no secret is needed.
set -uo pipefail
API="${UPTIME_API_URL:-https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/corpus-upload}"
SITE="${UPTIME_SITE_URL:-https://workspace.craftlyrobot.com/}"
TRIES="${UPTIME_TRIES:-4}"
WAIT="${UPTIME_WAIT_SECONDS:-30}"
# How long to keep looking; 0 looks once.
FOR="${UPTIME_FOR_MINUTES:-0}"
EVERY="${UPTIME_EVERY_SECONDS:-180}"

database_answers() {
  curl -sS -m 30 -X POST -H 'Authorization: Bearer cfk_uptime_probe' "$API" 2>&1 | grep -q 'Unauthorized or revoked CLI API key'
}
site_answers() { curl -sSf -m 20 -o /dev/null "$SITE"; }

check() {
  for what in database site; do
    ok=0
    for ((i = 1; i <= TRIES; i++)); do
      if "${what}_answers"; then ok=1; break; fi
      echo "$what: no answer (try $i of $TRIES)"
      [ "$i" -lt "$TRIES" ] && sleep "$WAIT"
    done
    if [ "$ok" -ne 1 ]; then
      echo "::error::The $what does not answer. See docs/runbooks/load-and-security.md, 'When the database stops answering'."
      exit 1
    fi
    echo "$what: ok"
  done
}

end=$((SECONDS + FOR * 60))
while :; do
  check
  [ "$SECONDS" -ge "$end" ] && break
  sleep "$EVERY"
done
