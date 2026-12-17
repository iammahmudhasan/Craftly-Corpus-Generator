# 0008 — Staging cleanup that works, and no retry copies

- **Status:** Accepted
- **Date:** 2026-12-17
- **Follows:** [0007](0007-durable-upload-intake.md)

## Context

The first recovery run (0007) found 127 unreferenced `.staging_` objects:

- 8 were lost uploads, now recovered;
- 90 were exact copies of archives already in the corpus;
- 29 were marked `needs_attention`.

This ADR records why the 90 and the 29 existed.

### Cause 1: contributors could not delete their own staging objects

Migration `20261203231500_admin_only_delete_and_trash_rls` limited DELETE on the `corpus-archives`
bucket to admins. The browser still calls `cleanupStagedStorageObjects` after these outcomes:

- a duplicate (`skipped_duplicate`);
- a rejection (`rejected_size`, failed row);
- a cancel.

Storage answers a DELETE that RLS refuses with success and an empty list. The client ignored the
result, so from 3 December every contributor's cleanup silently did nothing. Each such object
stayed in storage with no row.

### Cause 2: every retry staged a new copy

`stageSingleQueueItem` named the object `.staging_<random uuid>.zip`. When a commit failed or
timed out, the object was kept on purpose, because it might be the only copy. **Retry Failed**
then uploaded the same file again under a new random name. The later attempt committed, but the
earlier object was never revisited.

In the 90 copies, compare when each copy was staged (`object_created_at`) with when the matching
archive was committed (`created_at`):

| Pattern | Copies | Meaning |
| --- | --- | --- |
| Staged before the commit, 0.5–65 min | 73 | Earlier attempt timed out; a retry committed under a new path. For example, one contributor's 11 files on 2026-12-13 were staged at 19:30:51, staged again at 19:32:03 and committed at 19:41:35. |
| Staged after the commit, 2–53 min | 10 | A commit that the browser saw time out had succeeded on the server. The re-upload was caught as a duplicate, and its cleanup was refused (cause 1). |

The other 7 are retry copies, from 2026-12-15 18:14, of the 8 archives recovered in 0007.

Commits were slow enough to time out because of the GIN duplicate check fixed in 0007. Commits of
20 files took 40–60 s on 2026-12-12, against the 45 s client limit.

### The 29 `needs_attention` objects

A dry run with the new identity check (below) re-examined all 29. None matched an archive in the
corpus by manifest `batch_id` or member content, so none is a re-zipped copy.

- **24 from one contributor, 2026-12-12 19:31.** That run staged 84 files. Three commit batches of 20
  landed at 19:31:23, 19:32:25 and 19:33:07. The remaining 24 never committed, which fits the same
  slow-commit timeout. There were no upload diagnostics before 2026-12-13, so no report exists.
  On 2026-12-13 the contributor selected the files again, but the new `rights_status` rule rejected them in the
  browser. These are genuine lost uploads that fail only a rule introduced after they were made.
- **5 legacy (pre-r12) archives.** These are from two contributors: 2 files, each staged twice
  (07:33 and 07:41 on 2026-12-10), and 1 file from 2026-12-09. Legacy uploads were still
  accepted then. They were never committed, and today's gate refuses the legacy format.

## Decision

Migration `20261217200000_staging_cleanup.sql` (`schema.sql` section 29):

1. **Owners may delete their own unreferenced staging objects.** Policy
   `Owners delete own unreferenced staging objects` covers objects in the caller's own folder that
   `private.is_unreferenced_staging_object(name)` accepts: the name matches
   `<uuid>/.staging_*.zip` and no `corpus_uploads` row points at it. Archives (`corpus_NNNNNN.zip`)
   and staged files with a row stay admin-only.
2. **`idx_corpus_uploads_storage_path`.** Every "is this path referenced?" check previously
   scanned the table.
3. **`list_recoverable_staged_uploads(min_age, limit, include_needs_attention)`.**
   - With the third argument, an admin run re-examines `needs_attention` objects. The cron job
     never does.
   - A newer object at a path that already has a recovery record counts as a new upload.
     `record_staged_upload_recovery` restarts its attempt count.

Browser (`src/features/uploads/`):

- **One staging object per file.** `stagingPathFor()` names the object `.staging_<sha256>.zip`.
  On a retry the path already exists, and that object is this file (same hash), so the browser
  commits it instead of adding a copy. Without a hash it falls back to the batch uuid.
- **Cleanup counts what it deleted.** `cleanupStagedStorageObjects` logs any shortfall. Recovery
  handles whatever is left.

Recovery (`staged_recovery.ts`):

- **Deletes byte-identical copies.** An object that is byte-identical (same SHA-256) to an active
  archive is deleted, after a check that no row points at it. This is the only delete recovery
  makes.
- **Keeps edited copies.** An object with the same manifest `batch_id` or member content as an
  active archive (`readArchiveIdentity`) is marked `duplicate_copy` and kept, even if it fails
  today's gate. The contributor re-uploaded it, so it is not a lost upload.

## Consequences

- **The 90 existing copies stay for now.** Recovery has already recorded them, so it will not
  re-examine or delete them. `list_orphaned_corpus_storage_objects` (admin `cleanup_orphaned_storage`)
  can remove them.
- **The 29 were discarded** on 2026-12-17 by admin decision, with
  `corpus-upload?action=discard_staged_uploads`. This removed the objects and their recovery
  records, and nobody was asked to re-upload. The action only touches `needs_attention` objects
  that no row references, and it is a dry run unless `{"dry_run": false}`.
- **A cancelled upload is now actually deleted.** Before this change it was left behind and, after
  0007, would have been committed by recovery.
