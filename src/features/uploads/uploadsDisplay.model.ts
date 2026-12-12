import {
  SERVER_PAGE_SIZE,
  type computePaginatedSerialMap,
  type OversightSummary,
  type resolveArchiveDisplayInfo,
  type UploadSortOrder,
} from '../../lib/bulkDelete';
import { formatBytes } from '../../lib/supabase';
import type { CorpusUpload, UserProfile } from '../../types/database';

export interface UploadDisplayEntry {
  displaySerial: number;
  primaryFilename: string;
  uploaderName: string;
  uploaderAvatarUrl: string | null;
  formattedSize: string;
  dateLabel: string;
  timeLabel: string;
  trashedDateLabel: string | null;
  trashedTimeLabel: string | null;
  queuedDateLabel: string | null;
  queuedTimeLabel: string | null;
  qualityQueuedDateLabel: string | null;
  qualityQueuedTimeLabel: string | null;
}

export interface StatusFilterOption {
  value: string;
  label: string;
  count: number;
}

export function buildUploadDisplayMap(params: {
  uploads: CorpusUpload[];
  filteredTotal: number;
  currentPage: number;
  sortOrder: UploadSortOrder;
  canManageTraining: boolean;
  currentUserId: string | null;
  profile?: UserProfile | null;
  formatTimestamp: (iso: string) => { dateLabel: string; timeLabel: string };
  computePaginatedMap: typeof computePaginatedSerialMap;
  resolveArchiveInfo: typeof resolveArchiveDisplayInfo;
}): Map<string, UploadDisplayEntry> {
  const {
    uploads,
    filteredTotal,
    currentPage,
    sortOrder,
    canManageTraining,
    currentUserId,
    profile,
    formatTimestamp,
    computePaginatedMap,
    resolveArchiveInfo,
  } = params;

  const paginatedFallback = computePaginatedMap(
    uploads,
    filteredTotal,
    currentPage * SERVER_PAGE_SIZE,
    sortOrder
  );
  const map = new Map<string, UploadDisplayEntry>();
  for (const item of uploads) {
    const archiveDisplay = resolveArchiveInfo(item, {
      isAdminOversight: canManageTraining,
      fallbackSerial: paginatedFallback.get(item.id) ?? 1,
    });
    const isLiveCurrentUser = Boolean(currentUserId && item.uploaded_by === currentUserId);
    const uploaderName =
      (isLiveCurrentUser && profile?.full_name) ||
      item.uploader_profile?.full_name ||
      item.uploader_profile?.email ||
      `User ${item.uploaded_by.slice(0, 8)}`;
    const uploaderAvatarUrl = isLiveCurrentUser
      ? profile?.avatar_url ?? item.uploader_profile?.avatar_url ?? null
      : item.uploader_profile?.avatar_url ?? null;
    const { dateLabel, timeLabel } = formatTimestamp(item.created_at);
    const trashedFmt = item.trashed_at ? formatTimestamp(item.trashed_at) : null;
    const queuedFmt = item.training_queued_at ? formatTimestamp(item.training_queued_at) : null;
    const qualityQueuedFmt = item.quality_queued_at
      ? formatTimestamp(item.quality_queued_at)
      : null;
    map.set(item.id, {
      displaySerial: archiveDisplay.displaySerial,
      primaryFilename: archiveDisplay.primaryFilename,
      uploaderName,
      uploaderAvatarUrl,
      formattedSize: formatBytes(item.file_size_bytes),
      dateLabel,
      timeLabel,
      trashedDateLabel: trashedFmt?.dateLabel ?? null,
      trashedTimeLabel: trashedFmt?.timeLabel ?? null,
      queuedDateLabel: queuedFmt?.dateLabel ?? null,
      queuedTimeLabel: queuedFmt?.timeLabel ?? null,
      qualityQueuedDateLabel: qualityQueuedFmt?.dateLabel ?? null,
      qualityQueuedTimeLabel: qualityQueuedFmt?.timeLabel ?? null,
    });
  }
  return map;
}

export function buildStatusFilterOptions(
  canManageTraining: boolean,
  sc: OversightSummary['status_counts']
): StatusFilterOption[] {
  return [
    { value: 'all', label: 'All Statuses', count: sc.all },
    { value: 'queued', label: 'Queued', count: sc.queued },
    ...(canManageTraining
      ? [
          { value: 'in_quality_check', label: 'Quality Check', count: sc.in_quality_check },
          { value: 'needs_fix', label: 'Needs Fix', count: sc.needs_fix },
          { value: 'quality_passed', label: 'QC Passed', count: sc.quality_passed },
        ]
      : []),
    { value: 'in_training', label: 'In Training', count: sc.in_training },
    { value: 'completed', label: 'Completed', count: sc.completed },
    { value: 'failed', label: 'Failed', count: sc.failed },
  ];
}

export function computeSerialByIdMap(
  filteredUploads: CorpusUpload[],
  filteredTotal: number,
  currentPage: number,
  sortOrder: UploadSortOrder,
  canManageTraining: boolean,
  computePaginatedMap: typeof computePaginatedSerialMap
): Map<string, number> {
  const paginated = computePaginatedMap(
    filteredUploads,
    filteredTotal,
    currentPage * SERVER_PAGE_SIZE,
    sortOrder
  );
  const map = new Map<string, number>();
  for (const u of filteredUploads) {
    const fallback = paginated.get(u.id) ?? 1;
    if (canManageTraining) {
      map.set(
        u.id,
        typeof u.corpus_seq === 'number' && Number.isInteger(u.corpus_seq) && u.corpus_seq > 0
          ? u.corpus_seq
          : fallback
      );
    } else {
      map.set(
        u.id,
        typeof u.contributor_seq === 'number' &&
          Number.isInteger(u.contributor_seq) &&
          u.contributor_seq > 0
          ? u.contributor_seq
          : fallback
      );
    }
  }
  return map;
}

export function computeVirtualWindowBounds(params: {
  shouldVirtualize: boolean;
  totalRows: number;
  scrollTop: number;
  rowHeight: number;
  visibleCapacity: number;
  overscan: number;
}) {
  const { shouldVirtualize, totalRows, scrollTop, rowHeight, visibleCapacity, overscan } = params;
  if (!shouldVirtualize) {
    return {
      windowStartIndex: 0,
      windowEndIndex: totalRows,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0,
    };
  }
  const rawStart = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const maxStart = Math.max(0, totalRows - visibleCapacity - overscan);
  const windowStartIndex = Math.min(rawStart, maxStart);
  const windowEndIndex = Math.min(
    totalRows,
    Math.max(windowStartIndex + visibleCapacity + overscan * 2, visibleCapacity + overscan)
  );
  return {
    windowStartIndex,
    windowEndIndex,
    topSpacerHeight: windowStartIndex * rowHeight,
    bottomSpacerHeight: Math.max(0, (totalRows - windowEndIndex) * rowHeight),
  };
}
