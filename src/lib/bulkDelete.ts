import type { CorpusUpload, QualityStatus, TrainingStatus } from '../types/database';

export const DELETE_BATCH_SIZE = 25;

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

export function isAdminContributor(contributor: ContributorSummary): boolean {
  if (contributor.is_admin === true) return true;
  return String(contributor.role || '').trim().toLowerCase() === 'admin';
}

export function groupContributorsByRole(
  contributors: ContributorSummary[]
): GroupedContributors {
  const regularContributors: ContributorSummary[] = [];
  const adminContributors: ContributorSummary[] = [];

  for (const contributor of contributors) {
    if (isAdminContributor(contributor)) {
      adminContributors.push(contributor);
    } else {
      regularContributors.push(contributor);
    }
  }

  return { regularContributors, adminContributors };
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

export function chunkIds(ids: string[], chunkSize: number = DELETE_BATCH_SIZE): string[][] {
  const safeSize = Math.max(1, Math.floor(chunkSize));
  const unique = Array.from(new Set(ids.filter(Boolean)));
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += safeSize) {
    chunks.push(unique.slice(i, i + safeSize));
  }
  return chunks;
}

export function matchesUploadViewScope(
  upload: CorpusUpload,
  viewScope: UploadViewScope = 'active',
  options: { includeTrainingInActive?: boolean } = {}
): boolean {
  if (viewScope === 'trash') {
    return Boolean(upload.is_trashed);
  }
  if (viewScope === 'quality_check') {
    return !upload.is_trashed && Boolean(upload.in_quality_queue);
  }
  if (viewScope === 'training') {
    return (
      !upload.is_trashed &&
      !upload.in_quality_queue &&
      upload.training_status === 'in_training'
    );
  }
  if (options.includeTrainingInActive) {
    return !upload.is_trashed;
  }
  return (
    !upload.is_trashed &&
    !upload.in_quality_queue &&
    upload.training_status !== 'in_training'
  );
}

export function matchesStatusFilter(upload: CorpusUpload, statusFilter: string): boolean {
  if (!statusFilter || statusFilter === 'all') return true;
  if (statusFilter === 'quality_check' || statusFilter === 'in_quality_check') {
    return Boolean(upload.in_quality_queue) || upload.quality_status === 'in_quality_check';
  }
  if (statusFilter === 'needs_fix') {
    return upload.quality_status === 'needs_fix';
  }
  if (statusFilter === 'quality_passed') {
    return upload.quality_status === 'quality_passed';
  }
  if (statusFilter === 'in_training') {
    return (
      !upload.in_quality_queue &&
      (upload.training_status === 'in_training' || upload.status === 'processing')
    );
  }
  if (statusFilter === 'completed') {
    return upload.training_status === 'completed' || upload.status === 'completed';
  }
  if (statusFilter === 'queued') {
    return (
      upload.status === 'queued' &&
      !upload.in_quality_queue &&
      upload.training_status !== 'in_training'
    );
  }
  if (statusFilter === 'processing') {
    return (
      !upload.in_quality_queue &&
      (upload.status === 'processing' || upload.training_status === 'in_training')
    );
  }
  return upload.status === statusFilter;
}

export function filterUploadsForTable(
  uploads: CorpusUpload[],
  criteria: UploadFilterCriteria
): CorpusUpload[] {
  const q = criteria.searchQuery.trim().toLowerCase();
  const normalizedQ = q.startsWith('#') ? q.slice(1) : q;
  const viewScope: UploadViewScope = criteria.trashView ?? 'active';

  return uploads.filter((u) => {
    if (
      !matchesUploadViewScope(u, viewScope, {
        includeTrainingInActive: criteria.includeTrainingInActive,
      })
    ) {
      return false;
    }
    if (criteria.contributorIdFilter !== 'all' && u.uploaded_by !== criteria.contributorIdFilter) {
      return false;
    }
    if (!matchesStatusFilter(u, criteria.statusFilter)) {
      return false;
    }
    if (criteria.datasetFilter !== 'all' && u.dataset_name !== criteria.datasetFilter) {
      return false;
    }
    if (!q) return true;

    const displaySeq = criteria.serialById?.get(u.id);
    const seqMatch =
      (typeof displaySeq === 'number' &&
        (String(displaySeq) === normalizedQ || `#${displaySeq}` === q)) ||
      (typeof u.corpus_seq === 'number' &&
        (String(u.corpus_seq) === normalizedQ || `#${u.corpus_seq}` === q));

    return (
      seqMatch ||
      u.original_filename.toLowerCase().includes(q) ||
      u.batch_id.toLowerCase().includes(q) ||
      u.uploaded_by.toLowerCase().includes(q) ||
      u.dataset_name.toLowerCase().includes(q) ||
      Boolean(u.sha256 && u.sha256.toLowerCase().includes(q)) ||
      Boolean(u.quality_notes && u.quality_notes.toLowerCase().includes(q)) ||
      Boolean(u.uploader_profile?.email && u.uploader_profile.email.toLowerCase().includes(q)) ||
      Boolean(u.uploader_profile?.full_name && u.uploader_profile.full_name.toLowerCase().includes(q))
    );
  });
}

export function sortUploadsForDisplay(
  uploads: CorpusUpload[],
  options: {
    sortOrder?: UploadSortOrder;
    trashView?: UploadViewScope;
  } = {}
): CorpusUpload[] {
  const sortOrder = options.sortOrder ?? 'desc';
  const viewScope = options.trashView ?? 'active';
  const dir = sortOrder === 'asc' ? 1 : -1;

  return [...uploads].sort((a, b) => {
    const aTime =
      viewScope === 'trash'
        ? Date.parse(a.trashed_at || a.created_at)
        : viewScope === 'quality_check'
          ? Date.parse(a.quality_queued_at || a.created_at)
          : viewScope === 'training'
            ? Date.parse(a.training_queued_at || a.created_at)
            : Date.parse(a.created_at);
    const bTime =
      viewScope === 'trash'
        ? Date.parse(b.trashed_at || b.created_at)
        : viewScope === 'quality_check'
          ? Date.parse(b.quality_queued_at || b.created_at)
          : viewScope === 'training'
            ? Date.parse(b.training_queued_at || b.created_at)
            : Date.parse(b.created_at);

    if (aTime !== bTime) {
      return (aTime - bTime) * dir;
    }

    const aSeq = typeof a.corpus_seq === 'number' ? a.corpus_seq : 0;
    const bSeq = typeof b.corpus_seq === 'number' ? b.corpus_seq : 0;
    if (aSeq !== bSeq) {
      return (aSeq - bSeq) * dir;
    }

    return a.id.localeCompare(b.id) * dir;
  });
}

export function computeSequentialSerialMap(
  orderedUploads: CorpusUpload[],
  sortOrder: UploadSortOrder = 'desc'
): Map<string, number> {
  const map = new Map<string, number>();
  const total = orderedUploads.length;
  for (let i = 0; i < total; i++) {
    const serial = sortOrder === 'asc' ? i + 1 : total - i;
    map.set(orderedUploads[i].id, serial);
  }
  return map;
}

export interface VisibleSelectionStats {
  visibleSelectedCount: number;
  allVisibleSelected: boolean;
}

/**
 * Computes both selected count among visible IDs and whether all visible IDs are selected
 * in a single pass with an O(1) short-circuit when the selection set is empty.
 */
export function getVisibleSelectionStats(
  selectedIds: Set<string>,
  visibleIds: string[]
): VisibleSelectionStats {
  const totalVisible = visibleIds.length;
  if (totalVisible === 0 || selectedIds.size === 0) {
    return { visibleSelectedCount: 0, allVisibleSelected: false };
  }

  let visibleSelectedCount = 0;
  for (let i = 0; i < totalVisible; i++) {
    if (selectedIds.has(visibleIds[i])) {
      visibleSelectedCount += 1;
    }
  }

  return {
    visibleSelectedCount,
    allVisibleSelected: visibleSelectedCount === totalVisible,
  };
}

export function areAllVisibleSelected(selectedIds: Set<string>, visibleIds: string[]): boolean {
  if (visibleIds.length === 0 || selectedIds.size < visibleIds.length) return false;
  for (let i = 0; i < visibleIds.length; i++) {
    if (!selectedIds.has(visibleIds[i])) return false;
  }
  return true;
}

export function countVisibleSelected(selectedIds: Set<string>, visibleIds: string[]): number {
  if (visibleIds.length === 0 || selectedIds.size === 0) return 0;
  let count = 0;
  for (let i = 0; i < visibleIds.length; i++) {
    if (selectedIds.has(visibleIds[i])) count += 1;
  }
  return count;
}

export function toggleSingleSelection(selectedIds: Set<string>, id: string): Set<string> {
  const next = new Set(selectedIds);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  return next;
}

export function selectAllVisible(
  selectedIds: Set<string>,
  visibleIds: string[]
): Set<string> {
  if (visibleIds.length === 0) return selectedIds;
  if (selectedIds.size === 0) {
    return new Set(visibleIds);
  }

  let next: Set<string> | null = null;
  for (let i = 0; i < visibleIds.length; i++) {
    const id = visibleIds[i];
    if (!selectedIds.has(id)) {
      if (!next) next = new Set(selectedIds);
      next.add(id);
    }
  }
  return next ?? selectedIds;
}

export function deselectAllVisible(
  selectedIds: Set<string>,
  visibleIds: string[]
): Set<string> {
  if (selectedIds.size === 0 || visibleIds.length === 0) return selectedIds;

  // Fast path: when deselecting every currently selected ID (e.g., all rows visible), return an empty Set in O(N) checks
  if (visibleIds.length >= selectedIds.size) {
    let matchedCount = 0;
    let firstMatched = false;
    for (let i = 0; i < visibleIds.length; i++) {
      if (selectedIds.has(visibleIds[i])) {
        matchedCount += 1;
        firstMatched = true;
      }
    }
    if (!firstMatched) return selectedIds;
    if (matchedCount === selectedIds.size) return new Set();
  }

  let next: Set<string> | null = null;
  for (let i = 0; i < visibleIds.length; i++) {
    const id = visibleIds[i];
    if (selectedIds.has(id)) {
      if (!next) next = new Set(selectedIds);
      next.delete(id);
    }
  }
  return next ?? selectedIds;
}

export function clearSelection(selectedIds: Set<string>): Set<string> {
  return selectedIds.size === 0 ? selectedIds : new Set();
}

export function toggleSelectAllVisible(
  selectedIds: Set<string>,
  visibleIds: string[]
): Set<string> {
  if (visibleIds.length === 0) return selectedIds;
  if (areAllVisibleSelected(selectedIds, visibleIds)) {
    return deselectAllVisible(selectedIds, visibleIds);
  }
  return selectAllVisible(selectedIds, visibleIds);
}

async function executeChunkedLoop<
  TBatch extends { failedIds?: string[]; errors?: { id: string; reason: string }[] }
>(
  uploadIds: string[],
  batchFn: (chunk: string[]) => Promise<TBatch>,
  options: {
    chunkSize?: number;
    signal?: AbortSignal;
    failureLabel: string;
    onBatchProcessed: (res: TBatch, chunk: string[], state: { processed: number; total: number }) => void;
    onBatchError: (chunk: string[], message: string, state: { processed: number; total: number }) => void;
  }
): Promise<{ cancelled: boolean }> {
  const chunks = chunkIds(uploadIds, options.chunkSize ?? DELETE_BATCH_SIZE);
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  let processed = 0;
  let cancelled = false;

  for (const chunk of chunks) {
    if (options.signal?.aborted) {
      cancelled = true;
      break;
    }
    try {
      const res = await batchFn(chunk);
      processed += chunk.length;
      options.onBatchProcessed(res, chunk, { processed, total });
      if (options.signal?.aborted) {
        cancelled = true;
        break;
      }
    } catch (err) {
      if (options.signal?.aborted) {
        cancelled = true;
        break;
      }
      const msg = err instanceof Error ? err.message : options.failureLabel;
      processed += chunk.length;
      options.onBatchError(chunk, msg, { processed, total });
    }
  }

  return { cancelled };
}

export async function runChunkedTrashAction(
  uploadIds: string[],
  trashBatchFn: (chunk: string[]) => Promise<TrashBatchApiResponse>,
  options: {
    isTrashed: boolean;
    chunkSize?: number;
    signal?: AbortSignal;
    onChunkComplete?: (chunkUpdatedIds: string[], progress: ChunkedDeleteProgress) => void;
  }
): Promise<TrashBatchApiResponse> {
  const updatedIds: string[] = [];
  const failedIds: string[] = [];
  const errors: { id: string; reason: string }[] = [];
  let updatedCount = 0;
  let indexBatchesUpdatedCount = 0;

  const { cancelled } = await executeChunkedLoop(uploadIds, trashBatchFn, {
    chunkSize: options.chunkSize,
    signal: options.signal,
    failureLabel: 'Batch trash update request failed',
    onBatchProcessed(res, _chunk, { processed, total }) {
      const chunkUpdated = res.updatedIds || [];
      updatedIds.push(...chunkUpdated);
      failedIds.push(...(res.failedIds || []));
      errors.push(...(res.errors || []));
      updatedCount += Number(res.updatedCount || 0);
      indexBatchesUpdatedCount += Number(res.indexBatchesUpdatedCount || 0);
      options.onChunkComplete?.(chunkUpdated, {
        processed,
        total,
        deletedCount: updatedIds.length,
        failedCount: failedIds.length,
        storageDeletedCount: 0,
        dbDeletedCount: updatedCount,
      });
    },
    onBatchError(chunk, msg, { processed, total }) {
      for (const id of chunk) {
        failedIds.push(id);
        errors.push({ id, reason: msg });
      }
      options.onChunkComplete?.([], {
        processed,
        total,
        deletedCount: updatedIds.length,
        failedCount: failedIds.length,
        storageDeletedCount: 0,
        dbDeletedCount: updatedCount,
      });
    },
  });

  return {
    ok: !cancelled && failedIds.length === 0,
    cancelled,
    isTrashed: options.isTrashed,
    updatedIds,
    failedIds,
    updatedCount,
    indexBatchesUpdatedCount,
    errors,
  };
}

export async function runChunkedTrainingAction(
  uploadIds: string[],
  trainingBatchFn: (chunk: string[]) => Promise<TrainingStatusBatchApiResponse>,
  options: {
    trainingStatus: TrainingStatus;
    chunkSize?: number;
    signal?: AbortSignal;
    onChunkComplete?: (chunkUpdatedIds: string[], progress: ChunkedDeleteProgress) => void;
  }
): Promise<TrainingStatusBatchApiResponse> {
  const updatedIds: string[] = [];
  const failedIds: string[] = [];
  const errors: { id: string; reason: string }[] = [];
  let updatedCount = 0;

  const { cancelled } = await executeChunkedLoop(uploadIds, trainingBatchFn, {
    chunkSize: options.chunkSize,
    signal: options.signal,
    failureLabel: 'Batch training status update request failed',
    onBatchProcessed(res, _chunk, { processed, total }) {
      const chunkUpdated = res.updatedIds || [];
      updatedIds.push(...chunkUpdated);
      failedIds.push(...(res.failedIds || []));
      errors.push(...(res.errors || []));
      updatedCount += Number(res.updatedCount || 0);
      options.onChunkComplete?.(chunkUpdated, {
        processed,
        total,
        deletedCount: updatedIds.length,
        failedCount: failedIds.length,
        storageDeletedCount: 0,
        dbDeletedCount: updatedCount,
      });
    },
    onBatchError(chunk, msg, { processed, total }) {
      for (const id of chunk) {
        failedIds.push(id);
        errors.push({ id, reason: msg });
      }
      options.onChunkComplete?.([], {
        processed,
        total,
        deletedCount: updatedIds.length,
        failedCount: failedIds.length,
        storageDeletedCount: 0,
        dbDeletedCount: updatedCount,
      });
    },
  });

  return {
    ok: !cancelled && failedIds.length === 0,
    cancelled,
    trainingStatus: options.trainingStatus,
    updatedIds,
    failedIds,
    updatedCount,
    errors,
  };
}

export async function runChunkedQualityAction(
  uploadIds: string[],
  qualityBatchFn: (chunk: string[]) => Promise<QualityStatusBatchApiResponse>,
  options: {
    inQualityQueue: boolean | null;
    qualityStatus: QualityStatus | null;
    chunkSize?: number;
    signal?: AbortSignal;
    onChunkComplete?: (chunkUpdatedIds: string[], progress: ChunkedDeleteProgress) => void;
  }
): Promise<QualityStatusBatchApiResponse> {
  const updatedIds: string[] = [];
  const failedIds: string[] = [];
  const errors: { id: string; reason: string }[] = [];
  let updatedCount = 0;

  const { cancelled } = await executeChunkedLoop(uploadIds, qualityBatchFn, {
    chunkSize: options.chunkSize,
    signal: options.signal,
    failureLabel: 'Batch Quality Check update request failed',
    onBatchProcessed(res, _chunk, { processed, total }) {
      const chunkUpdated = res.updatedIds || [];
      updatedIds.push(...chunkUpdated);
      failedIds.push(...(res.failedIds || []));
      errors.push(...(res.errors || []));
      updatedCount += Number(res.updatedCount || 0);
      options.onChunkComplete?.(chunkUpdated, {
        processed,
        total,
        deletedCount: updatedIds.length,
        failedCount: failedIds.length,
        storageDeletedCount: 0,
        dbDeletedCount: updatedCount,
      });
    },
    onBatchError(chunk, msg, { processed, total }) {
      for (const id of chunk) {
        failedIds.push(id);
        errors.push({ id, reason: msg });
      }
      options.onChunkComplete?.([], {
        processed,
        total,
        deletedCount: updatedIds.length,
        failedCount: failedIds.length,
        storageDeletedCount: 0,
        dbDeletedCount: updatedCount,
      });
    },
  });

  return {
    ok: !cancelled && failedIds.length === 0,
    cancelled,
    inQualityQueue: options.inQualityQueue,
    qualityStatus: options.qualityStatus,
    updatedIds,
    failedIds,
    updatedCount,
    errors,
  };
}

export async function runChunkedDelete(
  uploadIds: string[],
  deleteBatchFn: (chunk: string[]) => Promise<DeleteBatchApiResponse>,
  options: {
    chunkSize?: number;
    signal?: AbortSignal;
    onChunkComplete?: (chunkDeletedIds: string[], progress: ChunkedDeleteProgress) => void;
  } = {}
): Promise<DeleteBatchApiResponse> {
  const deletedIds: string[] = [];
  const failedIds: string[] = [];
  const errors: { id: string; reason: string }[] = [];
  let storageDeletedCount = 0;
  let dbDeletedCount = 0;
  let indexBatchesDeletedCount = 0;

  const { cancelled } = await executeChunkedLoop(uploadIds, deleteBatchFn, {
    chunkSize: options.chunkSize,
    signal: options.signal,
    failureLabel: 'Batch delete request failed',
    onBatchProcessed(res, _chunk, { processed, total }) {
      const chunkDeleted = res.deletedIds || [];
      deletedIds.push(...chunkDeleted);
      failedIds.push(...(res.failedIds || []));
      errors.push(...(res.errors || []));
      storageDeletedCount += Number(res.storageDeletedCount || 0);
      dbDeletedCount += Number(res.dbDeletedCount || 0);
      indexBatchesDeletedCount += Number(res.indexBatchesDeletedCount || 0);
      options.onChunkComplete?.(chunkDeleted, {
        processed,
        total,
        deletedCount: deletedIds.length,
        failedCount: failedIds.length,
        storageDeletedCount,
        dbDeletedCount,
      });
    },
    onBatchError(chunk, msg, { processed, total }) {
      for (const id of chunk) {
        failedIds.push(id);
        errors.push({ id, reason: msg });
      }
      options.onChunkComplete?.([], {
        processed,
        total,
        deletedCount: deletedIds.length,
        failedCount: failedIds.length,
        storageDeletedCount,
        dbDeletedCount,
      });
    },
  });

  return {
    ok: !cancelled && failedIds.length === 0,
    cancelled,
    deletedIds,
    failedIds,
    storageDeletedCount,
    dbDeletedCount,
    indexBatchesDeletedCount,
    errors,
  };
}

export const SERVER_PAGE_SIZE = 100;
export const MAX_BULK_SELECT_MATCHING = 5000;
export const MAX_DOWNLOAD_ALL_ARCHIVES = 2000;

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

export const EMPTY_OVERSIGHT_SUMMARY: OversightSummary = {
  tab_counts: {
    active: 0,
    quality_check: 0,
    training: 0,
    trashed: 0,
  },
  status_counts: {
    all: 0,
    queued: 0,
    in_quality_check: 0,
    needs_fix: 0,
    quality_passed: 0,
    in_training: 0,
    completed: 0,
    failed: 0,
  },
  filtered_total: 0,
  datasets: [],
};

/**
 * Computes sequential `#1..#N` display numbers for a server-paginated slice
 * in O(pageSize) time, supporting up to millions of rows without full scans.
 */
export function computePaginatedSerialMap(
  pageUploads: Pick<CorpusUpload, 'id'>[],
  totalCount: number,
  offset: number,
  sortOrder: UploadSortOrder = 'desc'
): Map<string, number> {
  const map = new Map<string, number>();
  const safeTotal = Math.max(pageUploads.length + offset, Math.floor(totalCount));
  const safeOffset = Math.max(0, Math.floor(offset));
  for (let i = 0; i < pageUploads.length; i += 1) {
    const serial =
      sortOrder === 'asc'
        ? safeOffset + i + 1
        : Math.max(1, safeTotal - safeOffset - i);
    map.set(pageUploads[i].id, serial);
  }
  return map;
}

/**
 * Formats a global DB serial (`1..N`, including 1M+) into its canonical disk/storage
 * filename (`corpus_000001.zip`, expanding dynamically past 6 digits at `1,000,000+`).
 */
export function formatGlobalSerialFilename(corpusSeq: number | null | undefined): string | null {
  if (typeof corpusSeq !== 'number' || !Number.isInteger(corpusSeq) || corpusSeq <= 0) {
    return null;
  }
  return `corpus_${String(corpusSeq).padStart(6, '0')}.zip`;
}

export interface ArchiveDisplayInfo {
  displaySerial: number;
  primaryFilename: string;
  secondaryOriginalFilename: string | null;
  downloadFilename: string;
}

/**
 * Resolves table & download serial/filename labels cleanly per view:
 * - Admin Oversight (`isAdminOversight = true`): global disk serial (`#corpus_seq`) + `corpus_XXXXXX.zip`
 *   with original uploaded filename preserved as secondary metadata.
 * - Contributor Dashboard / My Uploads (`isAdminOversight = false`): strict per-contributor `1..K` serial
 *   (`contributor_seq` or paginated `1..K` fallback) + uploaded original filename.
 */
export function resolveArchiveDisplayInfo(
  upload: Pick<CorpusUpload, 'id' | 'corpus_seq' | 'contributor_seq' | 'original_filename'>,
  options: { isAdminOversight: boolean; fallbackSerial: number }
): ArchiveDisplayInfo {
  const globalFilename = formatGlobalSerialFilename(upload.corpus_seq);
  if (options.isAdminOversight) {
    const hasValidGlobalSeq =
      typeof upload.corpus_seq === 'number' &&
      Number.isInteger(upload.corpus_seq) &&
      upload.corpus_seq > 0;
    const displaySerial = hasValidGlobalSeq ? (upload.corpus_seq as number) : options.fallbackSerial;
    const primaryFilename = globalFilename ?? upload.original_filename;
    const secondaryOriginalFilename =
      globalFilename &&
      upload.original_filename &&
      globalFilename !== upload.original_filename
        ? upload.original_filename
        : null;
    return {
      displaySerial,
      primaryFilename,
      secondaryOriginalFilename,
      downloadFilename: globalFilename ?? upload.original_filename,
    };
  }

  const hasValidContributorSeq =
    typeof upload.contributor_seq === 'number' &&
    Number.isInteger(upload.contributor_seq) &&
    upload.contributor_seq > 0;
  return {
    displaySerial: hasValidContributorSeq
      ? (upload.contributor_seq as number)
      : options.fallbackSerial,
    primaryFilename: upload.original_filename,
    secondaryOriginalFilename: null,
    downloadFilename: upload.original_filename,
  };
}
