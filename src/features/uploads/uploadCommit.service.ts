import { BUCKET_NAME, supabase } from '../../lib/supabase';
import {
  chunkArray,
  classifyUniqueViolationError,
  formatUploadFailureReason,
  isDatabaseOrGatewayTimeoutError,
} from '../../lib/uploadDedupe';
import { withUploadTimeout } from './uploadZone.model';
import type {
  BatchSubmitRpcRow,
  FinalizeCandidate,
  QueueItem,
  StagedUploadCandidate,
} from './uploadZone.types';

export interface CommitBatchContext {
  userId: string;
  targetDataset: string;
  targetVersion: string;
  submitRpcName: string;
  cancelRequestedRef: { current: boolean };
  runDbInsert: <T>(fn: () => Promise<T>) => Promise<T>;
  releaseFingerprintsFor: (cand: StagedUploadCandidate) => void;
  recordFailureBurst: (delta?: number) => void;
  resetFailureBurst: () => void;
  markAnyUploaded: () => void;
  updateItemsBatch: (patches: Map<string, Partial<QueueItem>>) => void;
  enqueueFinalize: (candidates: FinalizeCandidate[]) => void;
  enqueueCleanup: (paths: string[]) => void;
}

/** Delete orphaned staging objects from storage in batches of 100. */
export async function cleanupStagedStorageObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  for (const chunk of chunkArray(paths, 100)) {
    await supabase.storage.from(BUCKET_NAME).remove(chunk).catch(() => {});
  }
}

async function commitChunkFallbackSingle(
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
      const isRetryable =
        isDatabaseOrGatewayTimeoutError(msg) ||
        msg.toLowerCase().includes('deadlock') ||
        msg.toLowerCase().includes('500');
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
      cleanupPaths.push(cand.storagePath);
      const rawMsg = dbError?.message || 'Database insert failed';
      const isUnique =
        !rawMsg.toLowerCase().includes('corpus_seq') &&
        (dbError?.code === '23505' ||
          rawMsg.includes('23505') ||
          rawMsg.toLowerCase().includes('duplicate'));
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

/** Commit a staged batch via transactional RPC with timeout verification and single-row fallback. */
export async function commitStagedBatchToDb(
  initialChunk: StagedUploadCandidate[],
  ctx: CommitBatchContext
): Promise<void> {
  let chunk = initialChunk;
  if (chunk.length === 0) return;

  const rpcPayload = chunk.map((cand) => ({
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

  let rpcRows: BatchSubmitRpcRow[] | null = null;
  let rpcError: { code?: string; message: string } | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await ctx.runDbInsert(() =>
        withUploadTimeout(
          supabase.rpc(ctx.submitRpcName, { p_items: rpcPayload }),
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

    if (
      rpcError?.code === 'PGRST202' ||
      rpcError?.message?.toLowerCase().includes(ctx.submitRpcName)
    ) {
      await commitChunkFallbackSingle(chunk, ctx);
      return;
    }

    const msg = rpcError?.message || '';
    const isTimeoutOrLock =
      isDatabaseOrGatewayTimeoutError(msg) ||
      msg.toLowerCase().includes('deadlock') ||
      msg.toLowerCase().includes('500');

    if (isTimeoutOrLock) {
      try {
        const { data: existingCommitted } = await withUploadTimeout(
          supabase
            .from('corpus_uploads')
            .select('id, batch_id, corpus_seq, storage_path')
            .in(
              'batch_id',
              chunk.map((c) => c.batchId)
            ),
          6000,
          'Batch verification timed out'
        );
        if (existingCommitted && existingCommitted.length > 0) {
          const byBatch = new Map<
            string,
            { id: string; corpus_seq: number | null; storage_path: string }
          >();
          for (const r of existingCommitted as {
            id: string;
            batch_id: string;
            corpus_seq: number | null;
            storage_path: string;
          }[]) {
            byBatch.set(r.batch_id, r);
          }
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
          ctx.updateItemsBatch(patches);
          if (finalizeAdded.length > 0) ctx.enqueueFinalize(finalizeAdded);
          if (remaining.length === 0) return;
          chunk = remaining;
        }
      } catch {
        // Proceed to retry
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

  const patches = new Map<string, Partial<QueueItem>>();
  const cleanupAdded: string[] = [];
  const errReason = formatUploadFailureReason(
    rpcError?.message || 'Batch database commit failed'
  );
  ctx.recordFailureBurst(chunk.length);
  for (const cand of chunk) {
    cleanupAdded.push(cand.storagePath);
    ctx.releaseFingerprintsFor(cand);
    patches.set(cand.item.id, { status: 'failed', reason: errReason });
  }
  ctx.updateItemsBatch(patches);
  ctx.enqueueCleanup(cleanupAdded);
}
