import { BUCKET_NAME, supabase } from '../../lib/supabase';
import { chunkArray, formatUploadFailureReason } from '../../lib/uploadDedupe';
import {
  type CommitBatchContext,
  formatSavedPendingCommitReason,
  isAmbiguousCommitError,
  shouldCleanupFailedStagingPath,
} from './uploadCommit.model';
import {
  applyRecoveredRows,
  verifyCommittedCandidates,
} from './uploadCommitVerify.service';
import { withUploadTimeout } from './uploadZone.model';
import { COMMIT_BUSY_MAX_RETRIES, UPLOAD_BUSY_REASON, busyBackoffMs, isCommitBusyError } from './uploadBackpressure.model';
import type {
  BatchSubmitRpcRow,
  FinalizeCandidate,
  QueueItem,
  StagedUploadCandidate,
} from './uploadZone.types';

export type { CommitBatchContext } from './uploadCommit.model';
export { shouldCleanupFailedStagingPath } from './uploadCommit.model';

/**
 * Return the subset of paths that no corpus_uploads row references.
 * Returns null when the check cannot be completed, so callers delete nothing.
 */
async function filterUnreferencedPaths(paths: string[]): Promise<string[] | null> {
  const referenced = new Set<string>();
  for (const chunk of chunkArray(paths, 100)) {
    try {
      const res = await withUploadTimeout(
        supabase.from('corpus_uploads').select('storage_path').in('storage_path', chunk),
        15000,
        'Cleanup reference check timed out'
      );
      if (res.error) return null;
      for (const row of (res.data || []) as { storage_path?: string | null }[]) {
        if (row.storage_path) referenced.add(row.storage_path);
      }
    } catch {
      return null;
    }
  }
  return paths.filter((p) => !referenced.has(p));
}

/**
 * Delete orphaned staging objects from storage in batches of 100.
 * Never deletes a path that a corpus_uploads row still points to: a retried commit
 * can report a duplicate for a row that an earlier, timed-out attempt already wrote.
 */
export async function cleanupStagedStorageObjects(paths: string[]): Promise<void> {
  const unique = [...new Set(paths.filter(Boolean))];
  if (unique.length === 0) return;
  const deletable = await filterUnreferencedPaths(unique);
  if (!deletable || deletable.length === 0) return;
  for (const chunk of chunkArray(deletable, 100)) {
    // Storage answers a delete that RLS refused with success and an empty list, so
    // count what went. Anything left is picked up by server-side staged recovery.
    const res = await supabase.storage.from(BUCKET_NAME).remove(chunk).catch(() => null);
    const removed = Array.isArray(res?.data) ? res.data.length : 0;
    if (removed < chunk.length) {
      console.warn(`Staging cleanup removed ${removed}/${chunk.length} objects; recovery will handle the rest.`);
    }
  }
}

/** Commit a staged batch via transactional RPC with timeout verification and single-row fallback. */
export async function commitStagedBatchToDb(
  initialChunk: StagedUploadCandidate[],
  ctx: CommitBatchContext
): Promise<void> {
  let chunk = initialChunk;
  if (chunk.length === 0) return;

  let rpcRows: BatchSubmitRpcRow[] | null = null;
  let rpcError: { code?: string; message: string } | null = null;

  let busyRetries = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    const attemptPayload = chunk.map((cand) => ({
      id: cand.item.id,
      batch_id: cand.batchId,
      original_filename: cand.originalFilename,
      storage_path: cand.storagePath,
      file_size_bytes: cand.fileSizeBytes,
      sha256: cand.sha256,
      content_sha256: cand.contentSha256,
      v21_batch_id: cand.v21BatchId,
      case_raw_hashes: cand.v21CaseRawHashes,
      case_ids: cand.v21CaseIds,
      mime_type: cand.mimeType,
      dataset_name: ctx.targetDataset,
      model_version: ctx.targetVersion,
      format_version: cand.item.formatVersion ?? 'r12.1-zip/1',
      r12_summary: cand.item.r12Summary ?? null,
    }));
    try {
      const res = await ctx.runDbInsert(() =>
        withUploadTimeout(
          supabase.rpc(ctx.submitRpcName, { p_items: attemptPayload }),
          45000,
          'Batch database commit timed out'
        )
      );
      if (!res.error && Array.isArray(res.data)) {
        rpcRows = res.data as BatchSubmitRpcRow[];
        rpcError = null;
        break;
      }
      rpcError = res.error;
    } catch (err) {
      rpcError = {
        message: err instanceof Error ? err.message : 'Batch database commit timed out',
      };
    }

    // Every commit slot busy (craftly_busy, nothing stored): back off and try again
    // without using up one of the three normal attempts.
    if (isCommitBusyError(rpcError) && busyRetries < COMMIT_BUSY_MAX_RETRIES) {
      ctx.updateItemsBatch(new Map(chunk.map((c) => [c.item.id, { reason: UPLOAD_BUSY_REASON.commit_busy }])));
      await new Promise((r) => setTimeout(r, busyBackoffMs(busyRetries)));
      busyRetries++;
      attempt--;
      continue;
    }

    const msg = rpcError?.message || '';
    const isTimeoutOrLock = isAmbiguousCommitError(msg);

    if (isTimeoutOrLock) {
      const ver = await verifyCommittedCandidates(chunk);
      if (ver.verified && ver.byBatch.size > 0) {
        chunk = applyRecoveredRows(chunk, ver.byBatch, ctx);
        if (chunk.length === 0) return;
      }
    }

    if (!isTimeoutOrLock || attempt === 2) break;
    await new Promise((r) =>
      setTimeout(r, 450 * (attempt + 1) + Math.floor(Math.random() * 250))
    );
  }

  if (rpcRows) {
    const candById = new Map(chunk.map((c) => [c.item.id, c]));
    const patches = new Map<string, Partial<QueueItem>>();
    const finalizeAdded: FinalizeCandidate[] = [];
    const cleanupAdded: string[] = [];

    for (const row of rpcRows) {
      const cand = candById.get(row.item_id);
      if (!cand) continue;
      if (row.status === 'uploaded' && row.upload_id) {
        ctx.markAnyUploaded();
        ctx.resetFailureBurst();
        patches.set(cand.item.id, {
          status: 'uploaded',
          reason: undefined,
          sha256: cand.sha256,
          contentSha256: cand.contentSha256,
          corpusSeq: typeof row.corpus_seq === 'number' ? row.corpus_seq : null,
          batchId: cand.batchId,
          storagePath: row.storage_path || cand.storagePath,
        });
        finalizeAdded.push({
          itemId: cand.item.id,
          uploadId: row.upload_id,
          batchId: cand.batchId,
          sha256: cand.sha256,
          contentSha256: cand.contentSha256,
        });
      } else if (row.status === 'skipped_duplicate' || row.status === 'rejected_size') {
        cleanupAdded.push(cand.storagePath);
        patches.set(cand.item.id, {
          status: row.status,
          reason: row.reason || 'Already uploaded',
        });
      } else {
        cleanupAdded.push(cand.storagePath);
        ctx.releaseFingerprintsFor(cand);
        ctx.recordFailureBurst();
        patches.set(cand.item.id, {
          status: 'failed',
          reason: formatUploadFailureReason(row.reason || 'Database insert failed'),
        });
      }
    }
    ctx.updateItemsBatch(patches);
    if (finalizeAdded.length > 0) ctx.enqueueFinalize(finalizeAdded);
    if (cleanupAdded.length > 0) ctx.enqueueCleanup(cleanupAdded);
    return;
  }

  const finalErrMsg = rpcError?.message || 'Batch database commit failed';
  const ambiguous = isAmbiguousCommitError(finalErrMsg);
  const finalVer = await verifyCommittedCandidates(chunk);
  if (finalVer.verified && finalVer.byBatch.size > 0) {
    chunk = applyRecoveredRows(chunk, finalVer.byBatch, ctx);
    if (chunk.length === 0) return;
  }

  const patches = new Map<string, Partial<QueueItem>>();
  const cleanupAdded: string[] = [];
  const errReason = ambiguous ? formatSavedPendingCommitReason(finalErrMsg) : formatUploadFailureReason(finalErrMsg);
  ctx.recordFailureBurst(chunk.length);
  for (const cand of chunk) {
    if (
      shouldCleanupFailedStagingPath({
        ambiguous,
        verifiedAbsent: finalVer.verified && !finalVer.committedPaths.has(cand.storagePath),
        isExplicitRejection: false,
      })
    ) {
      cleanupAdded.push(cand.storagePath);
    }
    ctx.releaseFingerprintsFor(cand);
    patches.set(cand.item.id, { status: 'failed', reason: errReason });
  }
  ctx.updateItemsBatch(patches);
  if (cleanupAdded.length > 0) ctx.enqueueCleanup(cleanupAdded);
}
