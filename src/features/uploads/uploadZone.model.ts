import type { R12Summary } from '../../lib/r12Validator';
import { corpusSizeRefusal } from './uploadSize.model';
import type { QueueCounts, QueueFilterTab, QueueItem } from './uploadZone.types';

/** Format canonical sequential archive filename when corpus_seq is assigned. */
export function formatSerialArchiveFilename(seq: number | null | undefined): string | null {
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq <= 0) return null;
  return `corpus_${String(seq).padStart(6, '0')}.zip`;
}

/** Race a promise-like value against a labeled timeout. */
export function withUploadTimeout<T>(
  promise: PromiseLike<T>,
  ms: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    Promise.resolve(promise),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(label)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** Aggregate per-status counts and completion percentage for the upload queue. */
export function computeQueueCounts(queue: QueueItem[]): QueueCounts {
  let queued = 0;
  let uploading = 0;
  let uploaded = 0;
  let skipped = 0;
  let rejected = 0;
  let cancelled = 0;
  let failed = 0;

  for (const item of queue) {
    if (item.status === 'queued') queued++;
    else if (item.status === 'uploading') uploading++;
    else if (item.status === 'uploaded') uploaded++;
    else if (item.status === 'skipped_duplicate') skipped++;
    else if (item.status === 'rejected_size') rejected++;
    else if (item.status === 'cancelled') cancelled++;
    else if (item.status === 'failed') failed++;
  }

  const total = queue.length;
  const processed = uploaded + skipped + rejected + cancelled + failed;
  const percent = total > 0 ? Math.round((processed / total) * 100) : 0;

  return {
    total,
    queued,
    uploading,
    uploaded,
    skipped,
    rejected,
    cancelled,
    failed,
    processed,
    percent,
  };
}

/** Filter queue items by the active queue filter tab. */
export function filterQueueItems(
  queue: QueueItem[],
  queueFilter: QueueFilterTab
): QueueItem[] {
  if (queueFilter === 'all') return queue;
  if (queueFilter === 'uploaded') return queue.filter((i) => i.status === 'uploaded');
  if (queueFilter === 'skipped') {
    return queue.filter(
      (i) => i.status === 'skipped_duplicate' || i.status === 'rejected_size'
    );
  }
  return queue.filter((i) => i.status === 'failed' || i.status === 'cancelled');
}

/** Partition validated queue items into preflight rejections/duplicates vs uploadable candidates. */
export function preflightQueueCandidates(params: {
  itemsToRun: QueueItem[];
  minFileSizeBytes?: number;
  maxFileSizeBytes: number;
  resolvedHashes: Map<string, string | null>;
  resolvedContentHashes: Map<string, string | null>;
  resolvedCaseRawHashes: Map<string, string[]>;
  resolvedDefects: Map<string, string>;
  resolvedSummaries: Map<string, R12Summary | null>;
  serverDuplicateReasons: Map<string, string>;
}): {
  preflightPatches: Map<string, Partial<QueueItem>>;
  uploadableItems: QueueItem[];
  existingHashes: Set<string>;
  existingContentHashes: Set<string>;
  existingCaseRawHashes: Set<string>;
} {
  const {
    itemsToRun,
    minFileSizeBytes = 0,
    maxFileSizeBytes,
    resolvedHashes,
    resolvedContentHashes,
    resolvedCaseRawHashes,
    resolvedDefects,
    resolvedSummaries,
    serverDuplicateReasons,
  } = params;

  const existingHashes = new Set<string>();
  const existingContentHashes = new Set<string>();
  const existingCaseRawHashes = new Set<string>();
  const preflightPatches = new Map<string, Partial<QueueItem>>();
  const uploadableItems: QueueItem[] = [];

  for (const item of itemsToRun) {
    const defect = resolvedDefects.get(item.id);
    if (defect) {
      preflightPatches.set(item.id, {
        status: 'failed',
        reason: defect,
        // A ZIP the R12 rules refused is a content rejection; only an unreadable file is a system failure.
        failureKind: defect.startsWith('Could not read file') ? 'system' : 'content',
        r12Summary: null,
      });
      continue;
    }

    // The file may have been repacked while it was read, so its final size is checked here.
    const sizeReason = corpusSizeRefusal(item.file.size, minFileSizeBytes, maxFileSizeBytes);
    if (sizeReason) {
      preflightPatches.set(item.id, {
        status: 'rejected_size',
        reason: sizeReason,
      });
      continue;
    }

    const preflightDupReason = serverDuplicateReasons.get(item.id);
    if (preflightDupReason) {
      preflightPatches.set(item.id, {
        status: 'skipped_duplicate',
        reason: preflightDupReason,
        sha256: resolvedHashes.get(item.id) ?? item.sha256 ?? null,
        contentSha256: resolvedContentHashes.get(item.id) ?? item.contentSha256 ?? null,
      });
      continue;
    }

    const fileSha256 = resolvedHashes.get(item.id) ?? item.sha256 ?? null;
    const fileContentSha256 = resolvedContentHashes.get(item.id) ?? item.contentSha256 ?? null;
    const fileCaseRawHashes = resolvedCaseRawHashes.get(item.id) ?? item.v21CaseRawHashes ?? [];

    if (fileSha256 && existingHashes.has(fileSha256)) {
      preflightPatches.set(item.id, {
        status: 'skipped_duplicate',
        reason: 'Duplicate file content (SHA-256)',
        sha256: fileSha256,
        contentSha256: fileContentSha256,
      });
      continue;
    }
    if (fileContentSha256 && existingContentHashes.has(fileContentSha256)) {
      preflightPatches.set(item.id, {
        status: 'skipped_duplicate',
        reason: 'Duplicate inner archive data (matching ZIP contents)',
        sha256: fileSha256,
        contentSha256: fileContentSha256,
      });
      continue;
    }
    if (fileCaseRawHashes.length > 0 && fileCaseRawHashes.some((h) => existingCaseRawHashes.has(h))) {
      preflightPatches.set(item.id, {
        status: 'skipped_duplicate',
        reason: 'Duplicate inner corpus case data in batch',
        sha256: fileSha256,
        contentSha256: fileContentSha256,
      });
      continue;
    }

    if (fileSha256) existingHashes.add(fileSha256);
    if (fileContentSha256) existingContentHashes.add(fileContentSha256);
    for (const h of fileCaseRawHashes) existingCaseRawHashes.add(h);

    uploadableItems.push({
      ...item,
      r12Summary: resolvedSummaries.get(item.id) ?? item.r12Summary ?? null,
      formatVersion:
        resolvedSummaries.get(item.id)?.format_version ?? item.formatVersion ?? null,
    });
  }

  return {
    preflightPatches,
    uploadableItems,
    existingHashes,
    existingContentHashes,
    existingCaseRawHashes,
  };
}

/** Merge streamed preparation patches into current queue items without mutating callers. */
export function applyChunkPreparationPatches(
  prev: QueueItem[],
  patches: Map<string, Partial<QueueItem>>
): QueueItem[] {
  return prev.map((item) => {
    const p = patches.get(item.id);
    return p ? { ...item, ...p } : item;
  });
}

/** Collect queued items ready for server duplicate verification from streamed chunk patches. */
export function collectReadyItemsForDuplicateCheck(
  provisionalById: Map<string, QueueItem>,
  patches: Map<string, Partial<QueueItem>>
): QueueItem[] {
  const ready: QueueItem[] = [];
  for (const [id, patch] of patches.entries()) {
    const base = provisionalById.get(id);
    if (!base) continue;
    const merged = { ...base, ...patch };
    if (merged.status === 'queued') ready.push(merged);
  }
  return ready;
}

/** Apply completed server duplicate RPC results onto queued items. */
export function applyServerDuplicateResults(
  prev: QueueItem[],
  checkedIds: Set<string>,
  dupMap: Map<string, string>,
  checkFailed: boolean
): QueueItem[] {
  return prev.map((item) => {
    if (item.status !== 'queued' || !checkedIds.has(item.id)) return item;
    if (dupMap.has(item.id)) {
      return {
        ...item,
        serverDeduped: true,
        status: 'skipped_duplicate',
        reason: dupMap.get(item.id) || 'Already uploaded (duplicate corpus)',
      };
    }
    return checkFailed ? item : { ...item, serverDeduped: true };
  });
}

/** Mark remaining queued items cancelled when the user cancels a batch. */
export function markQueuedItemsCancelled(prev: QueueItem[]): QueueItem[] {
  return prev.map((item) =>
    item.status === 'queued'
      ? { ...item, status: 'cancelled', reason: 'Cancelled by user' }
      : item
  );
}

/** Reset failed and cancelled queue items back to queued for retry. */
export function resetRetryableQueueItems(prev: QueueItem[]): QueueItem[] {
  return prev.map((item) =>
    item.status === 'failed' || item.status === 'cancelled'
      ? { ...item, status: 'queued', reason: undefined }
      : item
  );
}

/** Retain unfinished/failed/cancelled items when clearing completed queue rows. */
export function keepIncompleteQueueItems(prev: QueueItem[]): QueueItem[] {
  return prev.filter(
    (item) =>
      item.status === 'queued' ||
      item.status === 'uploading' ||
      item.status === 'failed' ||
      item.status === 'cancelled'
  );
}
