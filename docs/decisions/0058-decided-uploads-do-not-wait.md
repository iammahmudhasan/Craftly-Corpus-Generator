# 0058 — What the server has decided does not hold up the next upload

Date: 1 January 2027. Status: in force.

One member chose a single 212 KB file and it stayed on "Uploading". The server allows 300 waiting
archives per account, and 301 refused files of theirs were still in Supabase Storage. Staged recovery
had looked at each of them and written down that it was templated, but nothing took them away.

- `private.corpus_upload_room` does not count a `.staging_` object older than 15 minutes. The ceiling
  of 600 MB for all of Supabase Storage stays.
- `storage_sweep.ts` moves what recovery settled to R2 (`staging-archive/`, verified by SHA-256)
  and then removes it from Supabase: an extra or refused copy after an hour, one that needs
  attention after a week. Nothing is thrown away.
- The same pass gives a committed upload its serial file name when the request that should have done
  so died. Without it the archive never reached R2.
- After 15 minutes without room the browser says that the server is full and the file is fine.
- `cron.job_run_details` is pruned every night (`cron-log-cleanup`): three days, two weeks for jobs
  that run once a day or week. It was 92 MB of a 500 MB database.

Checks: `scripts/local-staging/settled-staging.sql` (CI job `schema`), `scripts/lib/r2.checks.mjs`,
`scripts/lib/load-safety.checks.mjs`.
