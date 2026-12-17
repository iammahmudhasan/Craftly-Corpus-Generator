import { isDatabaseOrGatewayTimeoutError } from '../../lib/uploadDedupe';
import type { FinalizeCandidate, QueueItem, StagedUploadCandidate } from './uploadZone.types';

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

export interface CommittedUploadRow {
  id: string;
  batch_id: string;
  corpus_seq: number | null;
  storage_path: string;
}

/** Return true for ambiguous network/gateway/timeout/5xx/lock errors where commit outcome is unknown. */
export function isAmbiguousCommitError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    isDatabaseOrGatewayTimeoutError(msg) ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('deadlock') ||
    // Match standalone HTTP 5xx codes only, never digits inside sizes, UUIDs or paths.
    /(?<![\w.-])50[0-4](?![\w.-])/.test(lower) ||
    lower.includes('network') ||
    lower.includes('fetch') ||
    lower.includes('connection') ||
    lower.includes('abort')
  );
}

/**
 * Only delete a staged blob when Postgres explicitly rejected it or verification proved zero DB rows exist.
 * Never delete a staged blob on timeouts or unverified errors.
 */
export function shouldCleanupFailedStagingPath(opts: {
  ambiguous: boolean;
  verifiedAbsent: boolean;
  isExplicitRejection: boolean;
}): boolean {
  if (opts.isExplicitRejection) return true;
  if (opts.ambiguous) return false;
  return opts.verifiedAbsent;
}

/**
 * Reason shown when a commit timed out after the ZIP reached storage. The bytes are
 * kept, and server-side recovery (corpus-upload?action=recover_staged_uploads, every
 * 15 minutes) adds them for their owner, so the contributor must not be told to upload again.
 */
export function formatSavedPendingCommitReason(rawMessage: string): string {
  const raw = String(rawMessage || 'Database commit timed out').trim();
  return `${raw} — your file is saved on the server and will be added to the corpus automatically within about 30 minutes. You do not need to upload it again.`;
}
