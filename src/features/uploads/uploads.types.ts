import type { R12Summary } from '../../lib/r12Validator';
import type { CheckerState } from '../r12';
import type { QualityStatus, TrainingStatus } from '../../types/database';

export interface IncomingHashCandidate<T = File> {
  id: string;
  file: T;
  name: string;
  size: number;
  type: string;
  sha256: string | null;
  contentSha256?: string | null;
  v21BatchId?: string | null;
  v21CaseIds?: string[];
  v21CaseRawHashes?: string[];
  validationError?: string | null;
  problems?: string[];
  r12Summary?: R12Summary | null;
  checker?: CheckerState | null;
  readError?: string | null;
}

export interface ClassifiedQueueCandidate<T = File> {
  id: string;
  file: T;
  status: 'queued' | 'skipped_duplicate' | 'rejected_size' | 'failed';
  reason?: string;
  /** 'content': the upload rules refused the ZIP; 'system': the file could not be read. */
  failureKind?: 'content' | 'system';
  /** Every problem found in a refused ZIP. */
  problems?: string[];
  sha256?: string | null;
  contentSha256?: string | null;
  v21BatchId?: string | null;
  v21CaseIds?: string[];
  v21CaseRawHashes?: string[];
  formatVersion?: string | null;
  r12Summary?: R12Summary | null;
  checker?: CheckerState | null;
}

export interface BatchQueueSnapItem {
  id: string;
  file: File;
  sha256?: string | null;
  contentSha256?: string | null;
  v21BatchId?: string | null;
  v21CaseIds?: string[];
  v21CaseRawHashes?: string[];
  r12Summary?: R12Summary | null;
}

export interface ContributorSummary {
  id: string;
  email: string | null;
  full_name: string | null;
  avatar_url?: string | null;
  role: string;
  is_admin?: boolean;
  upload_count: number;
  total_size_bytes: number;
}

export interface GroupedContributors {
  regularContributors: ContributorSummary[];
  adminContributors: ContributorSummary[];
}

export type UploadSortOrder = 'desc' | 'asc';
export type UploadViewScope = 'active' | 'quality_check' | 'training' | 'trash';

export interface UploadFilterCriteria {
  searchQuery: string;
  contributorIdFilter: string;
  statusFilter: string;
  datasetFilter: string;
  trashView?: UploadViewScope;
  includeTrainingInActive?: boolean;
  serialById?: Map<string, number>;
}

export interface QualityStatusBatchApiResponse {
  ok: boolean;
  cancelled?: boolean;
  inQualityQueue: boolean | null;
  qualityStatus: QualityStatus | null;
  updatedIds: string[];
  failedIds: string[];
  updatedCount: number;
  errors: { id: string; reason: string }[];
}

export interface TrainingStatusBatchApiResponse {
  ok: boolean;
  cancelled?: boolean;
  trainingStatus: TrainingStatus;
  updatedIds: string[];
  failedIds: string[];
  updatedCount: number;
  errors: { id: string; reason: string }[];
}

export interface TrashBatchApiResponse {
  ok: boolean;
  cancelled?: boolean;
  isTrashed: boolean;
  updatedIds: string[];
  failedIds: string[];
  updatedCount: number;
  indexBatchesUpdatedCount?: number;
  errors: { id: string; reason: string }[];
}

export interface DeleteBatchApiResponse {
  ok: boolean;
  cancelled?: boolean;
  deletedIds: string[];
  failedIds: string[];
  storageDeletedCount: number;
  dbDeletedCount: number;
  indexBatchesDeletedCount?: number;
  errors: { id: string; reason: string }[];
}

export interface ChunkedDeleteProgress {
  processed: number;
  total: number;
  deletedCount: number;
  failedCount: number;
  storageDeletedCount: number;
  dbDeletedCount: number;
}

export interface VisibleSelectionStats {
  visibleSelectedCount: number;
  allVisibleSelected: boolean;
}

export interface OversightSummary {
  tab_counts: {
    active: number;
    quality_check: number;
    training: number;
    trashed: number;
  };
  status_counts: {
    all: number;
    queued: number;
    in_quality_check: number;
    needs_fix: number;
    quality_passed: number;
    in_training: number;
    completed: number;
    failed: number;
  };
  filtered_total: number;
  datasets: string[];
}

export interface ArchiveDisplayInfo {
  displaySerial: number;
  primaryFilename: string;
  secondaryOriginalFilename: string | null;
  downloadFilename: string;
}
