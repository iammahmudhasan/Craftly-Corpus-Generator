# 0023: An archive the server refuses leaves the corpus by itself

Date: 2026-12-22. Status: accepted.

## Problem

The website checks an archive in the browser, and a signed-in account can skip the browser. The server screens every upload again (`upload-server-screen`), but a refusal only told the admins: the archive stayed in training, listings and counts until someone acted.

Checking on the server before the upload is saved was considered and left out: one archive needs up to a few seconds of edge CPU, and hundreds of people upload at once.

## Decision

- **Refused means held.** The screen calls `hold_rejected_upload`, which sets `status = 'failed'`. Every listing, the API and CLI downloads, the training plan, the duplicate check, the counts and the leaderboard already leave such rows out. The file, its serial number and the vault copy stay.
- **Nothing trains before the server has passed it.** An upload made since 19 December 15:00 UTC without a finished check is excluded from the training plan with reason `awaiting_server_check`.
- The screen runs every minute, five archives a run (300 an hour).
- The contributor gets a notification with the reason. Failed rows are not duplicates, so the fixed archive can be uploaded again.
- An admin can bring an archive back with the status menu (Failed → Queued). The screen does not hold it a second time.
- After 30 holds in 24 hours the function stops holding and returns `paused`: that many refusals point to a fault in our rules. The archives then stay out of training as unchecked, the screen retries them hourly, and admins get a diagnostic.
