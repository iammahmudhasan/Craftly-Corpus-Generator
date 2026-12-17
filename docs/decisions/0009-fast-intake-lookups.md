# 0009 — Fast intake lookups on a small instance

- **Status:** Accepted
- **Date:** 2026-12-17
- **Follows:** [0007](0007-durable-upload-intake.md), [0008](0008-staging-cleanup.md)

## Context

The lost uploads in 0007 and 0008 came from commits that ran past the browser's 45 s limit. After
0007 the duplicate check took milliseconds in tests, but tests run on a warm connection. This ADR
measures the whole commit on live data, inside transactions that were rolled back. The payload was
20 files with 45 case hashes and 45 case IDs each, the size of one browser commit batch.

### Finding 1: the database does not fit in memory

| | Size |
| --- | --- |
| Instance (no compute add-on) | 0.5 GB RAM |
| `shared_buffers` | 224 MB |
| Database | 872 MB |

When an index had been pushed out of memory, its first use was 100× slower:

| | Cold | Warm |
| --- | --- | --- |
| Probe 900 random case hashes in `corpus_case_hashes_pkey` | 0.2–0.9 s | 3–5 ms |

The buffer counts were the same in both cases. The time went to bringing pages back into memory,
not to the query plan.

### Finding 2: the old indexes were large

- `corpus_case_hashes_pkey` keyed 64-character text: 13 MB.
- The GIN index `idx_corpus_uploads_active_v21_case_hashes` was 15 MB. Duplicate checks stopped
  using it in 0007, but every insert still added about 45 entries per row. Its only remaining
  reader was the signed CLI upload duplicate check.

### Finding 3: the INSERT, not the duplicate check, dominated the commit

EXPLAIN ANALYZE of the 20-row insert showed `trg_sync_corpus_case_hashes` at 34 ms. For each row it
ran a DELETE and then an INSERT of about 45 hashes. Each hash also ran a foreign-key check that
takes a row lock.

The storage-existence trigger took 26 ms when cold. Inside `submit_corpus_uploads_batch` it reads
pages that the function's own check has just read, so it is kept as is. A shortcut that skipped it
was tried and rejected: a transaction-local flag would also have skipped the check for later
inserts in the same transaction.

## Decision

Migration `20261217210000_fast_intake_lookups.sql` (`schema.sql` section 30):

1. **Compact key for `corpus_case_hashes`.** A new column `hkey BIGINT` is
   `hashtextextended(hash, 0)`, and the primary key is now `(hkey, upload_id)`.
   - The key index shrinks from 13 MB to 3.6 MB.
   - Lookups probe `hkey` and then compare the full hash, so a 64-bit collision cannot cause a
     false duplicate. `private.active_case_hash_matches` works this way, and so does the new
     `public.find_active_case_hash_upload(text[])` (service role only).
2. **The GIN overlap index is dropped.** The signed CLI duplicate check calls
   `find_active_case_hash_upload`. It now checks all of the archive's hashes, not only the first
   100.
3. **The intake indexes stay in memory.** pg_cron job `warm-intake-indexes` runs every 5 minutes.
   `private.warm_intake_indexes()` loads the duplicate-check and commit indexes (about 13 MB) into
   shared buffers with `pg_prewarm`.

Migration `20261217220000_fast_batch_insert.sql` (`schema.sql` section 31):

4. **One statement syncs a batch insert.** New rows are written to `corpus_case_hashes` by a
   statement-level trigger on the transition table. Edits to `v21_case_raw_hashes` keep the
   per-row trigger.
5. **No per-hash foreign key.** Only these triggers write `corpus_case_hashes`. A statement-level
   `AFTER DELETE` trigger replaces `ON DELETE CASCADE`.

## Results

Measured on live data, 20-file batch, transactions rolled back:

| Step | Before | After |
| --- | --- | --- |
| `check_corpus_duplicates_batch`, warm connection | 20–180 ms | 19–23 ms (about 1 ms per file) |
| `submit_corpus_uploads_batch`, warm connection | 110–280 ms | 68–106 ms (3–5 ms per file) |
| `submit_corpus_uploads_batch`, first call on a connection | 150–390 ms | 98–146 ms |

- The browser's limit is 45 s, so a commit now has more than 300× headroom. The 2026-12-12 and
  2026-12-15 commits took 40–60 s.
- Correctness checks, all rolled back: a real duplicate is still found and a fake one is not; a
  direct insert with a missing storage object is still rejected; deleting an upload leaves no
  orphaned hash rows; the live side table matches `corpus_uploads` exactly (91,133 hashes).

## Consequences

- **Spikes remain possible.** A database larger than memory can still be slow on the first query
  after a long idle spell, or on a page the warm job does not cover. The dependable fix is more
  memory: the Micro (1 GB) or Small (2 GB) compute add-on. The code no longer depends on luck to
  stay under the timeout.
- **What remains is fixed work per row.** Index maintenance on `corpus_uploads` (about 55
  indexes, most of them small partial indexes) and the per-row serial and storage triggers make
  up most of what is left.
