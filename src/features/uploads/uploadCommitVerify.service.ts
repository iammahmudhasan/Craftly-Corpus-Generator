import { supabase } from '../../lib/supabase';
import type { CommitBatchContext, CommittedUploadRow } from './uploadCommit.model';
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
