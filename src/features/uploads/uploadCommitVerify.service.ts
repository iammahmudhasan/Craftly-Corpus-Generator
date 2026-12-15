import { supabase } from '../../lib/supabase';
import { classifyUniqueViolationError, formatUploadFailureReason } from '../../lib/uploadDedupe';
import {
  type CommitBatchContext,
  type CommittedUploadRow,
  isAmbiguousCommitError,
  shouldCleanupFailedStagingPath,
} from './uploadCommit.model';
import { withUploadTimeout } from './uploadZone.model';
import type { FinalizeCandidate, QueueItem, StagedUploadCandidate } from './uploadZone.types';

/** Verify whether staged candidates actually committed in corpus_uploads despite timeout/network error. */
export async function verifyCommittedCandidates(chunk: StagedUploadCandidate[]): Promise<{
  verified: boolean;
  byBatch: Map<string, CommittedUploadRow>;
  committedPaths: Set<string>;
}> {
  const byBatch = new Map<string, CommittedUploadRow>();
  const committedPaths = new Set<string>();
  if (chunk.length === 0) return { verified: true, byBatch, committedPaths };
  try {
    const batchIds = chunk.map((c) => c.batchId);
    const storagePaths = chunk.map((c) => c.storagePath);
    const [batchRes, pathRes] = await Promise.all([
      withUploadTimeout(
        supabase
          .from('corpus_uploads')
          .select('id, batch_id, corpus_seq, storage_path')
          .in('batch_id', batchIds),
        15000,
        'Batch verification timed out'
      ),
      withUploadTimeout(
        supabase.from('corpus_uploads').select('storage_path').in('storage_path', storagePaths),
        15000,
        'Storage path verification timed out'
      ),
    ]);
    if (batchRes.error || pathRes.error) {
      return { verified: false, byBatch, committedPaths };
    }
    for (const row of (batchRes.data || []) as CommittedUploadRow[]) {
      byBatch.set(row.batch_id, row);
      if (row.storage_path) committedPaths.add(row.storage_path);
    }
    for (const row of (pathRes.data || []) as { storage_path?: string }[]) {
      if (row.storage_path) committedPaths.add(row.storage_path);
    }
    return { verified: true, byBatch, committedPaths };
  } catch {
    return { verified: false, byBatch, committedPaths };
  }
}

/** Apply recovered committed DB rows back into queue state and return remaining uncommitted items. */
export function applyRecoveredRows(
  chunk: StagedUploadCandidate[],
  byBatch: Map<string, CommittedUploadRow>,
  ctx: CommitBatchContext
): StagedUploadCandidate[] {
  if (byBatch.size === 0) return chunk;
  const patches = new Map<string, Partial<QueueItem>>();
  const remaining: StagedUploadCandidate[] = [];
  const finalizeAdded: FinalizeCandidate[] = [];
  for (const cand of chunk) {
    const committed = byBatch.get(cand.batchId);
    if (committed) {
      ctx.markAnyUploaded();
      ctx.resetFailureBurst();
      patches.set(cand.item.id, {
        status: 'uploaded',
        reason: undefined,
        sha256: cand.sha256,
        contentSha256: cand.contentSha256,
        corpusSeq: committed.corpus_seq,
        batchId: cand.batchId,
        storagePath: committed.storage_path,
      });
      finalizeAdded.push({
        itemId: cand.item.id,
        uploadId: committed.id,
        batchId: cand.batchId,
        sha256: cand.sha256,
        contentSha256: cand.contentSha256,
      });
    } else {
      remaining.push(cand);
    }
  }
  if (patches.size > 0) ctx.updateItemsBatch(patches);
  if (finalizeAdded.length > 0) ctx.enqueueFinalize(finalizeAdded);
  return remaining;
}

/** Fallback single-row insert when batch RPC is unavailable, preserving staged blobs on ambiguous failures. */
export async function commitChunkFallbackSingle(
  chunk: StagedUploadCandidate[],
  ctx: CommitBatchContext
): Promise<void> {
  const patches = new Map<string, Partial<QueueItem>>();
  const cleanupPaths: string[] = [];
  const finalizeAdded: FinalizeCandidate[] = [];

  for (const cand of chunk) {
    if (ctx.cancelRequestedRef.current) {
      cleanupPaths.push(cand.storagePath);
      ctx.releaseFingerprintsFor(cand);
      patches.set(cand.item.id, { status: 'cancelled', reason: 'Cancelled by user' });
      continue;
    }

    let activeRecord: Record<string, unknown> = {
      batch_id: cand.batchId,
      uploaded_by: ctx.userId,
      original_filename: cand.originalFilename,
      storage_path: cand.storagePath,
      file_size_bytes: cand.fileSizeBytes,
      sha256: cand.sha256,
      ...(cand.contentSha256 ? { content_sha256: cand.contentSha256 } : {}),
      ...(cand.v21BatchId ? { v21_batch_id: cand.v21BatchId } : {}),
      ...(cand.v21CaseRawHashes.length > 0
        ? { v21_case_raw_hashes: cand.v21CaseRawHashes }
        : {}),
      mime_type: cand.mimeType,
      dataset_name: ctx.targetDataset,
      model_version: ctx.targetVersion,
      status: 'queued' as const,
    };

    let insertedRow: { id?: string; corpus_seq?: number | null } | null = null;
    let dbError: { code?: string; message: string } | null = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await ctx.runDbInsert(() =>
          withUploadTimeout(
            supabase
              .from('corpus_uploads')
              .insert([activeRecord])
              .select('id, corpus_seq')
              .single(),
            20000,
            'Database insert timed out'
          )
        );
        insertedRow = (res.data as { id?: string; corpus_seq?: number | null } | null) ?? null;
        dbError = res.error;
      } catch (err) {
        dbError = {
          message: err instanceof Error ? err.message : 'Database insert timed out',
        };
      }

      if (dbError && dbError.code === 'PGRST204') {
        const nextRec = { ...activeRecord };
        delete nextRec.v21_batch_id;
        delete nextRec.v21_case_raw_hashes;
        delete nextRec.content_sha256;
        activeRecord = nextRec;
        continue;
      }

      if (!dbError && insertedRow) break;
      const msg = dbError?.message || '';
      const isRetryable = isAmbiguousCommitError(msg);
      if (!isRetryable || attempt === 2 || ctx.cancelRequestedRef.current) break;
      await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
    }

    if (!dbError && insertedRow?.id) {
      ctx.markAnyUploaded();
      ctx.resetFailureBurst();
      patches.set(cand.item.id, {
        status: 'uploaded',
        reason: undefined,
        sha256: cand.sha256,
        contentSha256: cand.contentSha256,
        corpusSeq: typeof insertedRow.corpus_seq === 'number' ? insertedRow.corpus_seq : null,
        batchId: cand.batchId,
        storagePath: cand.storagePath,
      });
      finalizeAdded.push({
        itemId: cand.item.id,
        uploadId: insertedRow.id,
        batchId: cand.batchId,
        sha256: cand.sha256,
        contentSha256: cand.contentSha256,
      });
    } else {
      const rawMsg = dbError?.message || 'Database insert failed';
      const isUnique =
        !rawMsg.toLowerCase().includes('corpus_seq') &&
        (dbError?.code === '23505' ||
          rawMsg.includes('23505') ||
          rawMsg.toLowerCase().includes('duplicate'));
      const ambiguous = !isUnique && isAmbiguousCommitError(rawMsg);
      const ver = ambiguous
        ? await verifyCommittedCandidates([cand])
        : {
            verified: Boolean(dbError?.code),
            byBatch: new Map<string, CommittedUploadRow>(),
            committedPaths: new Set<string>(),
          };
      const committed = ver.byBatch.get(cand.batchId);
      if (committed) {
        ctx.markAnyUploaded();
        ctx.resetFailureBurst();
        patches.set(cand.item.id, {
          status: 'uploaded',
          reason: undefined,
          sha256: cand.sha256,
          contentSha256: cand.contentSha256,
          corpusSeq: committed.corpus_seq,
          batchId: cand.batchId,
          storagePath: committed.storage_path,
        });
        finalizeAdded.push({
          itemId: cand.item.id,
          uploadId: committed.id,
          batchId: cand.batchId,
          sha256: cand.sha256,
          contentSha256: cand.contentSha256,
        });
        continue;
      }
      if (
        shouldCleanupFailedStagingPath({
          ambiguous,
          verifiedAbsent: ver.verified && !ver.committedPaths.has(cand.storagePath),
          isExplicitRejection: isUnique || Boolean(dbError?.code && !ambiguous),
        })
      ) {
        cleanupPaths.push(cand.storagePath);
      }
      if (isUnique) {
        patches.set(cand.item.id, classifyUniqueViolationError(rawMsg));
      } else {
        ctx.releaseFingerprintsFor(cand);
        ctx.recordFailureBurst();
        patches.set(cand.item.id, {
          status: 'failed',
          reason: formatUploadFailureReason(rawMsg),
        });
      }
    }
  }

  ctx.updateItemsBatch(patches);
  if (finalizeAdded.length > 0) ctx.enqueueFinalize(finalizeAdded);
  if (cleanupPaths.length > 0) ctx.enqueueCleanup(cleanupPaths);
}
