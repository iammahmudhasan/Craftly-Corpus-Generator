import type { R12Summary } from '../../lib/r12Validator';
import type { CheckerState } from '../r12';
import {
  chunkArray,
  classifyIncomingFilesByHash,
  isValidZipFileMeta,
} from './uploadDedupe.model';
import { corpusSizeRefusal } from './uploadSize.model';
import { createConcurrencyLimiter } from './uploadSnapshot.service';
import type { IncomingHashCandidate } from './uploads.types';
import type { QueueItem, SnapshotZipResult } from './uploadZone.types';

/** Builds instant provisional queue items so large file selections render immediately before async hashing. */
export function buildProvisionalQueueItems(
  incoming: File[],
  maxFileSizeBytes: number,
  minFileSizeBytes = 0
): QueueItem[] {
  return incoming.map((file) => {
    const id = crypto.randomUUID();
    if (!isValidZipFileMeta(file.name, file.type)) {
      return { id, file, status: 'failed', reason: 'Invalid format (.zip only)' };
    }
    const sizeReason = corpusSizeRefusal(file.size, minFileSizeBytes, maxFileSizeBytes);
    if (sizeReason) {
      return { id, file, status: 'rejected_size', reason: sizeReason };
    }
    return { id, file, status: 'queued' };
  });
}

async function snapshotSingleIncomingItem(
  item: QueueItem,
  maxFileSizeBytes: number,
  snapshotFile: (file: File) => Promise<SnapshotZipResult>
): Promise<IncomingHashCandidate<File>> {
  const { id, file } = item;
  let snappedFile = file;
  let sha256: string | null = null;
  let contentSha256: string | null = null;
  let v21BatchId: string | null = null;
  let v21CaseIds: string[] = [];
  let v21CaseRawHashes: string[] = [];
  let validationError: string | null = null;
  let problems: string[] = [];
  let r12Summary: R12Summary | null = null;
  let checker: CheckerState | null = null;
  let readError: string | null = null;

  if (isValidZipFileMeta(file.name, file.type) && file.size <= maxFileSizeBytes) {
    let snapTimer: ReturnType<typeof setTimeout> | null = null;
    try {
      const snap = await Promise.race([
        snapshotFile(file),
        new Promise<SnapshotZipResult>((_, reject) => {
          snapTimer = setTimeout(() => reject(new Error('File inspection timed out after 30s')), 30000);
        }),
      ]);
      snappedFile = snap.file;
      sha256 = snap.sha256;
      contentSha256 = snap.contentSha256;
      v21BatchId = snap.v21BatchId;
      v21CaseIds = snap.v21CaseIds;
      v21CaseRawHashes = snap.v21CaseRawHashes;
      validationError = snap.r12Defect ?? null;
      problems = snap.r12Problems ?? [];
      r12Summary = snap.r12Summary ?? null;
      checker = snap.checker ?? null;
      readError = snap.readError;
    } catch (err) {
      readError = err instanceof Error ? err.message : 'Unable to read file from device storage';
    } finally {
      if (snapTimer) clearTimeout(snapTimer);
    }
  }
  return {
    id,
    file: snappedFile,
    name: file.name,
    size: file.size,
    type: file.type,
    sha256,
    contentSha256,
    v21BatchId,
    v21CaseIds,
    v21CaseRawHashes,
    validationError,
    problems,
    r12Summary,
    checker,
    readError,
  };
}

/** Streams snapshotting, validation, and local deduplication in responsive main-thread chunks. */
export async function streamPrepareQueueItems(params: {
  provisionalItems: QueueItem[];
  existingQueueSnapshot: QueueItem[];
  maxFileSizeBytes: number;
  snapshotFile: (file: File) => Promise<SnapshotZipResult>;
  isCancelled: () => boolean;
  onProgress?: (doneCount: number, totalCount: number) => void;
  onChunkReady: (patches: Map<string, Partial<QueueItem>>, doneCount: number, totalCount: number) => void;
}): Promise<QueueItem[]> {
  const {
    provisionalItems,
    existingQueueSnapshot,
    maxFileSizeBytes,
    snapshotFile,
    isCancelled,
    onProgress,
    onChunkReady,
  } = params;
  const targets = provisionalItems.filter((it) => it.status === 'queued');
  if (targets.length === 0) return [];

  const activeItems = existingQueueSnapshot.filter(
    (item) => item.status === 'queued' || item.status === 'uploading' || item.status === 'uploaded'
  );
  const seenHashes = new Set<string>(
    activeItems.map((i) => i.sha256).filter((h): h is string => typeof h === 'string' && h.length === 64)
  );
  const seenContentHashes = new Set<string>(
    activeItems.map((i) => i.contentSha256).filter((h): h is string => typeof h === 'string' && h.length === 64)
  );
  const seenCaseRawHashes = new Set<string>(activeItems.flatMap((i) => i.v21CaseRawHashes ?? []));
  const seenBatchIds = new Set<string>(
    activeItems.map((i) => i.v21BatchId?.toLowerCase()).filter((b): b is string => Boolean(b))
  );

  const readyQueued: QueueItem[] = [];
  const snapLimit = createConcurrencyLimiter(10);
  const chunks = chunkArray(targets, 25);
  let doneCount = 0;
  let liveDone = 0;

  for (const chunk of chunks) {
    if (isCancelled()) break;
    const candidates = await Promise.all(
      chunk.map((item) =>
        snapLimit(async () => {
          const res = await snapshotSingleIncomingItem(item, maxFileSizeBytes, snapshotFile);
          liveDone += 1;
          if (!isCancelled()) {
            onProgress?.(liveDone, targets.length);
          }
          return res;
        })
      )
    );
    if (isCancelled()) break;

    const classified = classifyIncomingFilesByHash(
      candidates,
      seenHashes,
      maxFileSizeBytes,
      seenContentHashes,
      seenCaseRawHashes,
      seenBatchIds
    );
    const patches = new Map<string, Partial<QueueItem>>();
    for (const cls of classified) {
      patches.set(cls.id, {
        file: cls.file,
        status: cls.status,
        reason: cls.reason,
        // Without this a rule rejection reached diagnostics as a system failure and never auto-resolved.
        failureKind: cls.failureKind,
        problems: cls.problems,
        sha256: cls.sha256 ?? null,
        contentSha256: cls.contentSha256 ?? null,
        v21BatchId: cls.v21BatchId ?? null,
        v21CaseIds: cls.v21CaseIds ?? [],
        v21CaseRawHashes: cls.v21CaseRawHashes ?? [],
        formatVersion: cls.formatVersion ?? null,
        r12Summary: cls.r12Summary ?? null,
        checker: cls.checker ?? null,
      });
      if (cls.status === 'queued') {
        readyQueued.push(cls as QueueItem);
        if (cls.sha256) seenHashes.add(cls.sha256);
        if (cls.contentSha256) seenContentHashes.add(cls.contentSha256);
        if (cls.v21BatchId) seenBatchIds.add(cls.v21BatchId.toLowerCase());
        for (const h of cls.v21CaseRawHashes ?? []) seenCaseRawHashes.add(h);
      }
    }
    doneCount += chunk.length;
    onChunkReady(patches, doneCount, targets.length);
    if (doneCount < targets.length) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  return readyQueued;
}

/** Snapshot incoming ZIP files into memory, extract hashes, and run R12 pre-validation. */
export async function snapshotIncomingQueueFiles(params: {
  incoming: File[];
  maxFileSizeBytes: number;
  snapshotFile: (file: File) => Promise<SnapshotZipResult>;
}): Promise<IncomingHashCandidate<File>[]> {
  const { incoming, maxFileSizeBytes, snapshotFile } = params;
  const snapLimit = createConcurrencyLimiter(16);
  return Promise.all(
    incoming.map((file) =>
      snapLimit(() =>
        snapshotSingleIncomingItem(
          { id: crypto.randomUUID(), file, status: 'queued' },
          maxFileSizeBytes,
          snapshotFile
        )
      )
    )
  );
}
