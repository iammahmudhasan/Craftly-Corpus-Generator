# 0007 — Durable upload intake: fast duplicate checks and staged-upload recovery

- **Status:** Accepted
- **Date:** 2026-12-17

## Context

A browser upload has three steps:

1. store the ZIP at `<owner>/.staging_<batch>.zip`;
2. commit the row with `submit_corpus_uploads_batch` (45 s limit);
3. rename the object to `<owner>/corpus_NNNNNN.zip`.

On 2026-12-15 at 18:10–18:15 UTC, step 2 timed out three times for one contributor's 8 archives
(`corpus (462)`–`(475)`). The bytes were in storage, but no row existed. The contributor was told to
"re-select the .zip and retry", had already deleted the local files, and the archives were missing
from the corpus. The same had happened on 2026-12-13 (`corpus (315)`, 11 files).

### Root cause

The duplicate check matched case hashes with a GIN overlap
(`v21_case_raw_hashes && ARRAY[...]`). Above about 100 hashes the planner's GIN path gets very slow.
One multi-file batch carries hundreds to thousands of hashes. Measured on the live database:

| Batch | Before | After |
| --- | --- | --- |
| 30 new archives (1,350 case hashes), `check_corpus_duplicates_batch` | 17.8 s first call, 3–4 s after | 27–34 ms |
| 1,348 hashes, active-match lookup | 1.2–2.3 s | 24–50 ms |

`submit_corpus_uploads_batch` runs that check, then runs it again while it holds the global serial
lock (`pg_advisory_xact_lock`). A second batch from anyone waits for that lock. Two or three large
batches at the same time therefore passed 45 s. That evening a maintenance migration was also being
applied, which made the database busier still.

Recorded statistics for `submit_corpus_uploads_batch` (`pg_stat_statements`): 391 calls, mean 2.2 s,
max 44 s.

### Contributing design gaps

- **No server-side completion.** Only the browser could finish a commit. If the tab was closed or
  the commit kept failing, the staged file stayed with no row and nobody was told.
- **Orphan cleanup could delete the only copy.** `cleanup_orphaned_storage` deleted any
  unreferenced `.staging_` object older than an hour. It ran manually (`scripts/maintain-corpus.mjs`).
- **The error message told contributors to upload again.**

## Decision

Migration `20261217190000_durable_upload_intake.sql` (`schema.sql` section 28):

1. **`corpus_case_hashes`** (`hash`, `upload_id`), a btree lookup table.
   - A trigger on `corpus_uploads` keeps it in step with `v21_case_raw_hashes`.
   - `private.active_case_hash_matches()` joins it on `unnest(...)`, which avoids the slow
     `= ANY(array)` plan.
   - `check_corpus_duplicates_batch`, `submit_corpus_uploads_batch` and
     `assert_corpus_upload_not_duplicate` use it. Their bodies are otherwise unchanged.
   - The `corpus_index_cases` lookups also join on `unnest`.
2. **`staged_upload_recoveries`** logs one outcome per staging object:
   - `recovered`
   - `duplicate_copy`
   - `needs_attention`
   - `failed` (retried up to 5 times)
3. **`list_orphaned_corpus_storage_objects`** returns a `.staging_` object only when recovery marked
   it `duplicate_copy`, meaning its bytes or content are already in the corpus.
4. **Scheduled recovery.** pg_cron job `staged-upload-recovery` runs every 15 minutes and calls
   `corpus-upload?action=recover_staged_uploads`. It authenticates with the vault secret
   `staged_recovery_secret`. `schedule_staged_upload_recovery(url)` sets this up once per environment.

`supabase/functions/corpus-upload/staged_recovery.ts`, through an adapter tested in
`scripts/lib/recovery.checks.mjs`, does the following:

- **Selects** unreferenced `.staging_` objects older than 20 minutes, oldest first, for at most
  90 s per run.
- **Skips duplicates.** It downloads each object and hashes it. If the same file is already an
  active archive, it marks the object `duplicate_copy`.
- **Screens** the rest with the server r12 gate (`screenR12Archive`). If the archive fails today's
  gate, or is a legacy format, it marks it `needs_attention` and keeps the file for an admin.
- **Commits** the rest with the same `submit_corpus_uploads_batch` the browser uses, as the folder's
  owner, under the original file name from the upload diagnostics. It then renames the object to
  `corpus_NNNNNN.zip`.
- **Resolves** open `db_commit` diagnostics once every file in them is in the corpus.
- **Never deletes** an object. Superseded by [0008](0008-staging-cleanup.md), which deletes byte-identical copies.

Admins can run the action themselves. It defaults to a dry run:
`POST corpus-upload?action=recover_staged_uploads {"dry_run": false}`.

The browser now reports a timed-out commit as "saved on the server, added automatically, no need to
upload again" (`formatSavedPendingCommitReason`).

## Consequences

- **First run on 2026-12-17:** the job examined 127 staging objects.
  - 8 recovered as #9316–#9323: the archives from 2026-12-15.
  - 90 were copies of archives already in the corpus.
  - 29 marked `needs_attention`. 24 are from 2026-12-12 and lack `rights_status`, which the
    2026-12-13 gate requires. 5 are legacy pre-r12 archives. Their causes are in
    [0008](0008-staging-cleanup.md).
- A file that passed the gate when it was uploaded can fail a stricter gate later. It then waits in
  `needs_attention` instead of entering the corpus unchecked.
- Maintenance that locks `corpus_uploads` (large migrations, storage repair) still delays commits.
  Uploads made during it are now recovered rather than lost.
