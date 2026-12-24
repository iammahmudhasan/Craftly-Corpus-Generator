import type { R12Summary } from '../../lib/r12Validator';
import type { CheckerState } from '../r12';
import type {
  prepareBatchQueueSnapshots,
  snapshotZipFileToMemory,
} from '../../lib/uploadDedupe';

export type SnapshotZipResult = Awaited<ReturnType<typeof snapshotZipFileToMemory>>;

export type BulkItemStatus =
  | 'queued'
  | 'uploading'
  | 'uploaded'
  | 'skipped_duplicate'
  | 'rejected_size'
  | 'cancelled'
  | 'failed';

export type QueueFilterTab = 'all' | 'uploaded' | 'skipped' | 'failed';

export interface QueueItem {
  id: string;
  file: File;
  status: BulkItemStatus;
  reason?: string;
  /** 'content' when the upload rules refused the ZIP (the reason says what to fix). */
  failureKind?: 'content' | 'system';
  /** Every problem found in a refused ZIP (the reason shows the first few). */
  problems?: string[];
  sha256?: string | null;
  contentSha256?: string | null;
  v21BatchId?: string | null;
  v21CaseIds?: string[];
  v21CaseRawHashes?: string[];
  formatVersion?: string | null;
  r12Summary?: R12Summary | null;
  /** What corpus_check.py left in the ZIP; not set when the file was not read. */
  checker?: CheckerState | null;
  serverDeduped?: boolean;
  corpusSeq?: number | null;
  batchId?: string;
  storagePath?: string;
}

export interface DuplicateCheckRpcRow {
  item_id: string;
  is_duplicate: boolean;
  match_type: string | null;
  reason: string | null;
}

export interface StagedUploadCandidate {
  item: QueueItem;
  batchId: string;
  storagePath: string;
  originalFilename: string;
  fileSizeBytes: number;
  mimeType: string;
  sha256: string | null;
  contentSha256: string | null;
  v21BatchId: string | null;
  v21CaseIds: string[];
  v21CaseRawHashes: string[];
}

export interface FinalizeCandidate {
  itemId: string;
  uploadId: string;
  batchId: string;
  sha256: string | null;
  contentSha256: string | null;
}

export interface BatchSubmitRpcRow {
  item_id: string;
  status: string;
  reason: string | null;
  upload_id: string | null;
  corpus_seq: number | null;
  storage_path: string | null;
}

export interface QueueCounts {
  total: number;
  queued: number;
  uploading: number;
  uploaded: number;
  skipped: number;
  rejected: number;
  cancelled: number;
  failed: number;
  processed: number;
  percent: number;
}

export interface UploadQueueConfig {
  minFileSizeBytes: number;
  maxFileSizeBytes: number;
  storageUploadConcurrency: number;
  finalizeConcurrency: number;
  dbCommitBatchSize: number;
  finalizeBatchSize: number;
  duplicateCheckChunkSize: number;
  consecutiveFailureWarningThreshold: number;
  defaultDatasetName: string;
  defaultModelVersion: string;
  submitRpcName: string;
  duplicateCheckRpcName: string;
  contentHashField: string;
  finalizeBatchAction: string;
  finalizeSingleAction: string;
  stagingPrefix: string;
  dbInsertLimiter: <T>(fn: () => Promise<T>) => Promise<T>;
  snapshotFile: (file: File) => Promise<SnapshotZipResult>;
  prepareSnapshots: typeof prepareBatchQueueSnapshots;
  ensureAccessToken: () => Promise<{ userId: string; accessToken: string } | { error: string }>;
}
