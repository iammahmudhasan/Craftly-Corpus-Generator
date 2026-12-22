# 0011 — Corpus archives in Cloudflare R2

- **Status:** Accepted
- **Date:** 2026-12-17
- **Follows:** [0007](0007-durable-upload-intake.md), [0010](0010-retire-case-keys.md)

## Context

The `corpus-archives` bucket held 9,663 archives (886 MB) against the free plan's 1 GB of
storage, and it grows by about 60 MB a day. Cloudflare R2's free tier gives 10 GB of storage and
free egress. Many database guarantees depend on `storage.objects`, the database's view of
Supabase Storage:

- the submit RPC's existence and size checks;
- the `verify_corpus_upload_storage_object` trigger;
- staged-upload recovery;
- the orphan cleanup;
- the storage audit.

## Decision

**Uploads do not change.** The browser still stages each ZIP in Supabase Storage and commits it
with `submit_corpus_uploads_batch`, so every check at submit time is unchanged. A file in flight
is never in R2.

**A scheduled job moves finalized archives.** `corpus-upload?action=offload_archives_to_r2` runs
every minute from pg_cron (every 10 minutes at first, every 3 from `faster_r2_offload`, every
minute from `upload_load_safety` on 22 Dec 2026), as `r2-archive-offload`, authenticated with the staged-recovery
vault secret. It takes rows that meet all of these conditions:

- at their canonical `corpus_NNNNNN.zip` path;
- untouched for one minute (30 minutes before `upload_load_safety`);
- still in Supabase Storage.

For each one, the job:

1. downloads the archive and checks its size and SHA-256 against the row; a mismatch is reported
   and the archive is left in place;
2. PUTs it to R2 under the same key with `x-amz-checksum-sha256`, so R2 rejects any byte that
   differs;
3. HEADs the object and checks its size and checksum;
4. calls `mark_corpus_uploads_in_r2`, which locks the row, rechecks its path, size and SHA-256,
   records the object in `corpus_r2_objects`, and sets `storage_provider = 'r2'`;
5. deletes the Supabase copy. `list_r2_redundant_supabase_copies` lists only objects whose rows
   already read from R2.

A failure at any step leaves the archive readable where it was. The next run retries; the PUT is
idempotent.

**The database keeps its guarantees for R2.** `corpus_r2_objects` is to R2 what `storage.objects`
is to Supabase Storage. Only the service role can write it.

- The storage trigger checks R2 rows against `corpus_r2_objects`. It now also fires when
  `storage_provider` changes, so a row cannot switch to R2 unless a verified copy is recorded.
- `update_corpus_serial_storage_path` and the batch variant never move an R2 archive.
- `get_corpus_storage_audit` counts R2 archives as present.
- Swap repair skips R2 rows.

**Reads go through one door.** `_shared/archive_storage.ts` has the same methods as
`supabase.storage.from('corpus-archives')`: `download`, `createSignedUrl(s)`, `remove` and an
upsert `upload`. It serves a path from R2 when `corpus_r2_objects` lists it, and from Supabase
otherwise. `corpus-api`, `corpus-cli`, training exports, reconcile and delete use it.

The browser now gets download links from `corpus-upload?action=archive_links`. That action applies
the bucket's read policy: the caller's own folder, or any folder for admins.

**No SDK.** `_shared/r2_sigv4.ts` signs requests with WebCrypto. It is checked against AWS's
published GET, PUT (encoded key) and presigned-URL examples in `scripts/lib/r2.checks.mjs`.

## Verification (live, 2026-12-17)

- `?action=r2_health` passed every step:
  - put;
  - a wrong checksum was rejected;
  - head size and checksum;
  - get;
  - signed URL;
  - CORS for the site's origin;
  - delete.
- A dry run on 50 archives matched every recorded SHA-256 and size.
- 5 archives (serials 1–5) were moved. Their links downloaded byte-identical files (SHA-256
  checked) with the site's CORS origin. The audit showed 9,663 archives present (9,658 Supabase +
  5 R2) and none missing.

## Consequences

- Supabase Storage holds only in-flight uploads and the last minute or two of archives. Scheduled
  runs also empty `corpus-staging` into R2 (`staging-archive/`), so Supabase Storage stays small.
- The one-time move of the existing 886 MB downloads it once from Supabase Storage. That counts
  toward Supabase egress (5 GB a month on the free plan). Reads from R2 have no egress fees.
- Measured on 2026-12-22, when the month's egress passed the quota (about 6.5 GB): the two one-time
  moves were 1.47 GB (929 MB of archives on 17 December, 536 MB of `corpus-staging` on 21 December).
  Before the one-minute offload, most new archives were also downloaded twice or three times (screen,
  then offload). An API upload now writes its own R2 copy (`direct_r2_copy.ts`), so it is not
  downloaded at all; the offload job moves website uploads and anything that failed. The nightly
  `pg_dump` also counts, uncompressed.
- R2 keys are Edge Function secrets. A bucket-scoped "Object Read & Write" token is enough.
  Rotating the token means updating `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`.
- To stop the job: `SELECT cron.unschedule('r2-archive-offload');`. Archives already in R2 stay
  readable.
