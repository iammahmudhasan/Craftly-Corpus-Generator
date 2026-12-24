import {
  repairR12CrlfArchiveBytes,
  sanitizeR12AttributionArchiveBytes,
  validateR12ArchiveBytes,
  type R12Summary,
} from '../../lib/r12Validator';
import { readCheckerState, type CheckerState } from '../r12';
import { extractNormalizedZipEntries, inspectZipContentBytes } from '../../lib/zipContentInspect';
import { MAX_UPLOAD_ZIP_BYTES } from './uploads.constants';
import { normalizeZipMimeType } from './uploadDedupe.model';
import type { BatchQueueSnapItem } from './uploads.types';

/** The one-line reason of a refused ZIP: its first problems and how many more there are. */
export function summarizeDefects(defects: string[]): string {
  const more = defects.length - 4;
  return defects.slice(0, 4).join(' | ') + (more > 0 ? ` | and ${more} more` : '') || 'Invalid r12.1-zip/1 corpus archive';
}

/** Computes lowercase hex SHA-256 digest for in-memory ZIP bytes. */
export async function computeBytesSha256Hex(buffer: ArrayBuffer | Uint8Array): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const bytes = buffer instanceof Uint8Array ? new Uint8Array(buffer) : new Uint8Array(buffer);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Snapshots a browser `File` into an in-memory `File` backed by `Uint8Array`, validates `r12.1-zip/1`,
 * and auto-repairs harmless CRLF line endings when the original SHA-256 manifest verifies cleanly.
 */
export async function snapshotZipFileToMemory(file: File): Promise<{
  file: File;
  sha256: string | null;
  contentSha256: string | null;
  v21BatchId: string | null;
  v21CaseIds: string[];
  v21CaseRawHashes: string[];
  r12Defect?: string | null;
  /** Every problem the upload rules found, for the copy button. */
  r12Problems?: string[];
  r12Summary?: R12Summary | null;
  checker?: CheckerState | null;
  readError: string | null;
}> {
  try {
    const buffer = await file.arrayBuffer();
    let bytes = new Uint8Array(buffer);
    let currentExtracted = await extractNormalizedZipEntries(bytes, 64 << 20).catch(() => null);
    // Before our own repairs, which change the files the checker saw.
    const checker = currentExtracted ? await readCheckerState(currentExtracted) : null;
    // Run lossless canonical normalization (AI attribution, CRLF/BOM/NFC, schema synonyms, UTF-8 offsets) BEFORE strict validation
    const canonicalized = await sanitizeR12AttributionArchiveBytes(bytes, currentExtracted).catch(() => null);
    if (canonicalized && canonicalized.byteLength <= MAX_UPLOAD_ZIP_BYTES) {
      bytes = canonicalized;
      currentExtracted = await extractNormalizedZipEntries(bytes, 64 << 20).catch(() => null);
    } else if (currentExtracted) {
      const crlfRepaired = await repairR12CrlfArchiveBytes(bytes).catch(() => null);
      if (crlfRepaired && crlfRepaired.byteLength <= MAX_UPLOAD_ZIP_BYTES) {
        bytes = crlfRepaired;
        currentExtracted = await extractNormalizedZipEntries(bytes, 64 << 20).catch(() => null);
      }
    }
    let [sha256, fingerprint, r12Result] = await Promise.all([
      computeBytesSha256Hex(bytes).catch(() => null),
      inspectZipContentBytes(bytes, currentExtracted).catch(() => ({
        contentSha256: null,
        v21BatchId: null,
        v21CaseIds: [] as string[],
        v21CaseRawHashes: [] as string[],
      })),
      validateR12ArchiveBytes(bytes, { preExtracted: currentExtracted }).catch((err) => ({
        valid: false,
        defects: [err instanceof Error ? err.message : 'r12.1-zip/1 validation error'],
        batchId: null,
        caseIds: [] as string[],
        caseRawHashes: [] as string[],
        summary: null,
      })),
    ]);
    const normalizedType = normalizeZipMimeType(file.type);
    const memoryFile =
      typeof File === 'function'
        ? new File([bytes], file.name, {
            type: normalizedType,
            lastModified: file.lastModified || Date.now(),
          })
        : file;
    return {
      file: memoryFile,
      sha256,
      contentSha256: fingerprint.contentSha256,
      v21BatchId: r12Result.batchId ?? fingerprint.v21BatchId,
      v21CaseIds: r12Result.caseIds.length > 0 ? r12Result.caseIds : fingerprint.v21CaseIds,
      v21CaseRawHashes: r12Result.caseRawHashes.length > 0 ? r12Result.caseRawHashes : fingerprint.v21CaseRawHashes,
      r12Defect: r12Result.valid
        ? null
        : summarizeDefects(r12Result.defects),
      r12Problems: r12Result.valid ? [] : r12Result.defects,
      r12Summary: r12Result.summary && checker ? { ...r12Result.summary, checker } : r12Result.summary,
      checker,
      readError: null,
    };
  } catch (err) {
    return {
      file,
      sha256: null,
      contentSha256: null,
      v21BatchId: null,
      v21CaseIds: [],
      v21CaseRawHashes: [],
      r12Defect: null,
      r12Summary: null,
      readError: err instanceof Error ? err.message : 'Unable to read file from device storage',
    };
  }
}

/**
 * FIFO async concurrency limiter for decoupling Storage uploads, bounded Postgres inserts,
 * and parallel serial-storage finalizations.
 */
export function createConcurrencyLimiter(maxConcurrent: number) {
  const limit = Math.max(1, Math.floor(maxConcurrent || 1));
  let activeCount = 0;
  const waiters: Array<() => void> = [];

  return async function runLimited<T>(task: () => Promise<T>): Promise<T> {
    if (activeCount >= limit) {
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
    activeCount += 1;
    try {
      return await task();
    } finally {
      activeCount -= 1;
      const next = waiters.shift();
      if (next) next();
    }
  };
}

/** Concurrently snapshots, hashes, and validates a queued batch of ZIP files in memory. */
export async function prepareBatchQueueSnapshots(
  itemsToRun: BatchQueueSnapItem[],
  maxFileSizeBytes: number
) {
  const resolvedHashes = new Map<string, string>();
  const resolvedContentHashes = new Map<string, string>();
  const resolvedCaseRawHashes = new Map<string, string[]>();
  const resolvedV21BatchIds = new Map<string, string>();
  const resolvedV21CaseIds = new Map<string, string[]>();
  const resolvedDefects = new Map<string, string>();
  const resolvedSummaries = new Map<string, R12Summary>();
  const memoryFiles = new Map<string, File>();

  const prepLimit = createConcurrencyLimiter(16);
  await Promise.all(
    itemsToRun.map((item) =>
      prepLimit(async () => {
        if (item.file.size > maxFileSizeBytes) return;
        if (
          item.sha256 &&
          item.r12Summary &&
          (item.contentSha256 !== undefined || item.v21CaseRawHashes !== undefined)
        ) {
          resolvedHashes.set(item.id, item.sha256);
          if (item.contentSha256) resolvedContentHashes.set(item.id, item.contentSha256);
          if (item.v21BatchId) resolvedV21BatchIds.set(item.id, item.v21BatchId);
          if (item.v21CaseIds?.length) resolvedV21CaseIds.set(item.id, item.v21CaseIds);
          if (item.v21CaseRawHashes?.length) resolvedCaseRawHashes.set(item.id, item.v21CaseRawHashes);
          resolvedSummaries.set(item.id, item.r12Summary);
          memoryFiles.set(item.id, item.file);
          return;
        }
        const snap = await snapshotZipFileToMemory(item.file);
        memoryFiles.set(item.id, snap.file);
        if (snap.readError) {
          resolvedDefects.set(
            item.id,
            `Could not read file (${snap.readError}). Save to Downloads and re-select.`
          );
          return;
        }
        if (snap.r12Defect) {
          resolvedDefects.set(item.id, snap.r12Defect);
          return;
        }
        if (snap.r12Summary) resolvedSummaries.set(item.id, snap.r12Summary);
        if (snap.sha256) resolvedHashes.set(item.id, snap.sha256);
        if (snap.contentSha256) resolvedContentHashes.set(item.id, snap.contentSha256);
        if (snap.v21BatchId) resolvedV21BatchIds.set(item.id, snap.v21BatchId);
        if (snap.v21CaseIds.length) resolvedV21CaseIds.set(item.id, snap.v21CaseIds);
        if (snap.v21CaseRawHashes.length) resolvedCaseRawHashes.set(item.id, snap.v21CaseRawHashes);
      })
    )
  );

  return {
    resolvedHashes,
    resolvedContentHashes,
    resolvedCaseRawHashes,
    resolvedV21BatchIds,
    resolvedV21CaseIds,
    resolvedDefects,
    resolvedSummaries,
    memoryFiles,
  };
}
