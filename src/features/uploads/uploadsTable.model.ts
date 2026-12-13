import type { CorpusUpload } from '../../types/database';
import { DELETE_BATCH_SIZE } from './uploads.constants';
import type {
  ArchiveDisplayInfo,
  ContributorSummary,
  GroupedContributors,
  UploadFilterCriteria,
  UploadSortOrder,
  UploadViewScope,
} from './uploads.types';

/** Returns true if a contributor summary belongs to an admin user. */
export function isAdminContributor(contributor: ContributorSummary): boolean {
  if (contributor.is_admin === true) return true;
  return String(contributor.role || '').trim().toLowerCase() === 'admin';
}

/** Splits contributors into regular contributors and admins. */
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

/** Deduplicates IDs and splits them into fixed-size chunks. */
export function chunkIds(ids: string[], chunkSize: number = DELETE_BATCH_SIZE): string[][] {
  const safeSize = Math.max(1, Math.floor(chunkSize));
  const unique = Array.from(new Set(ids.filter(Boolean)));
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += safeSize) {
    chunks.push(unique.slice(i, i + safeSize));
  }
  return chunks;
}

/** Checks whether an upload belongs in the selected table view scope. */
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

/** Checks whether an upload matches the status pill filter. */
export function matchesStatusFilter(upload: CorpusUpload, statusFilter: string): boolean {
  if (!statusFilter || statusFilter === 'all') return true;
  if (statusFilter === 'quality_check' || statusFilter === 'in_quality_check') {
    return Boolean(upload.in_quality_queue) || upload.quality_status === 'in_quality_check';
  }
  if (statusFilter === 'needs_fix') return upload.quality_status === 'needs_fix';
  if (statusFilter === 'quality_passed') return upload.quality_status === 'quality_passed';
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

/** Filters uploads by view scope, contributor, status, dataset, and free-text query. */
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
    if (!matchesStatusFilter(u, criteria.statusFilter)) return false;
    if (criteria.datasetFilter !== 'all' && u.dataset_name !== criteria.datasetFilter) return false;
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

/** Sorts uploads deterministically by scope timestamp, sequence number, and ID. */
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
    const pickTime = (u: CorpusUpload) =>
      viewScope === 'trash'
        ? Date.parse(u.trashed_at || u.created_at)
        : viewScope === 'quality_check'
          ? Date.parse(u.quality_queued_at || u.created_at)
          : viewScope === 'training'
            ? Date.parse(u.training_queued_at || u.created_at)
            : Date.parse(u.created_at);

    const aTime = pickTime(a);
    const bTime = pickTime(b);
    if (aTime !== bTime) return (aTime - bTime) * dir;

    const aSeq = typeof a.corpus_seq === 'number' ? a.corpus_seq : 0;
    const bSeq = typeof b.corpus_seq === 'number' ? b.corpus_seq : 0;
    if (aSeq !== bSeq) return (aSeq - bSeq) * dir;

    return a.id.localeCompare(b.id) * dir;
  });
}

/** Maps ordered rows to sequential 1..N display numbers. */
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

/** Resolves table & download serial/filename labels cleanly per admin vs contributor view. */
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
