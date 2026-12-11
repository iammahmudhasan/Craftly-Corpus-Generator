import { inspectZipContentBytes } from './zipContentInspect';
import {
  repairR12CrlfArchiveBytes,
  validateR12ArchiveBytes,
  type R12Summary,
} from './r12Validator';

export const MAX_UPLOAD_ZIP_BYTES = 5242880; // 5 MB

export const ALLOWED_BUCKET_ZIP_MIMES = new Set([
  'application/zip',
  'application/x-zip-compressed',
  'application/octet-stream',
  'multipart/x-zip',
]);

/**
 * Maps mobile/OS-specific MIME types (e.g. `application/x-zip`, empty string) to a MIME
 * accepted by the `corpus-archives` Storage bucket so uploads never fail with 415.
 */
export function normalizeZipMimeType(mimeType: string | null | undefined): string {
  const base = String(mimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (ALLOWED_BUCKET_ZIP_MIMES.has(base)) {
    return base;
  }
  return 'application/zip';
}

export function isTransientNetworkUploadError(message: string | null | undefined): boolean {
  const lower = String(message || '').toLowerCase();
  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('fetch failed') ||
    lower.includes('timed out')
  );
}

export function isDatabaseOrGatewayTimeoutError(message: string | null | undefined): boolean {
  const lower = String(message || '').toLowerCase();
  return (
    lower.includes('connection to the database timed out') ||
    lower.includes('database insert timed out') ||
    lower.includes('database insert retry timed out') ||
    lower.includes('statement timeout') ||
    lower.includes('lock timeout') ||
    lower.includes('storage upload timed out') ||
    /\b(522|544)\b/.test(lower)
  );
}

export function formatUploadFailureReason(rawMessage: string | null | undefined): string {
  const raw = String(rawMessage || 'Upload failed').trim() || 'Upload failed';
  if (isDatabaseOrGatewayTimeoutError(raw)) {
    return `${raw} — Supabase database or storage is temporarily unreachable (check or restart the Supabase project database, then click Retry Failed)`;
  }
  if (isTransientNetworkUploadError(raw)) {
    return `${raw} — check network/VPN connection or re-select the .zip from local Downloads and retry`;
  }
  return raw;
}

/**
 * Snapshots a browser `File` into an in-memory `File` backed by a `Uint8Array` alongside its
 * SHA-256 hex digest. Prevents Android/mobile `content://` File descriptor errors
 * (`ERR_UPLOAD_FILE_CHANGED` -> `Failed to fetch` after `OPTIONS 200`) once `<input>` resets
 * or during retries.
 */
export async function snapshotZipFileToMemory(file: File): Promise<{
  file: File;
  sha256: string | null;
  contentSha256: string | null;
  v21BatchId: string | null;
  v21CaseIds: string[];
  v21CaseRawHashes: string[];
  r12Defect?: string | null;
  r12Summary?: R12Summary | null;
  readError: string | null;
}> {
  try {
    const buffer = await file.arrayBuffer();
    let bytes = new Uint8Array(buffer);
    let [sha256, fingerprint, r12Result] = await Promise.all([
      computeBytesSha256Hex(bytes).catch(() => null),
      inspectZipContentBytes(bytes).catch(() => ({
        contentSha256: null,
        v21BatchId: null,
        v21CaseIds: [] as string[],
        v21CaseRawHashes: [] as string[],
      })),
      validateR12ArchiveBytes(bytes).catch((err) => ({
        valid: false,
        defects: [err instanceof Error ? err.message : 'r12.1-zip/1 validation error'],
        batchId: null,
        caseIds: [] as string[],
        caseRawHashes: [] as string[],
        summary: null,
      })),
    ]);
    if (
      !r12Result.valid &&
      /CRLF line endings found/i.test(r12Result.defects[0] || '')
    ) {
      const repaired = await repairR12CrlfArchiveBytes(bytes).catch(() => null);
      if (repaired && repaired.byteLength <= MAX_UPLOAD_ZIP_BYTES) {
        const rechecked = await validateR12ArchiveBytes(repaired).catch(() => null);
        if (rechecked?.valid) {
          bytes = repaired;
          r12Result = rechecked;
          [sha256, fingerprint] = await Promise.all([
            computeBytesSha256Hex(bytes).catch(() => null),
            inspectZipContentBytes(bytes).catch(() => fingerprint),
          ]);
        }
      }
    }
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
      r12Defect: r12Result.valid ? null : (r12Result.defects[0] || 'Invalid r12.1-zip/1 corpus archive'),
      r12Summary: r12Result.summary,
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

export async function computeBytesSha256Hex(buffer: ArrayBuffer | Uint8Array): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const bytes = buffer instanceof Uint8Array ? new Uint8Array(buffer) : new Uint8Array(buffer);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function isValidZipFileMeta(name: string, mimeType: string): boolean {
  const isZipExtension = name.toLowerCase().endsWith('.zip');
  const isZipMime =
    mimeType === 'application/zip' ||
    mimeType === 'application/x-zip-compressed' ||
    mimeType === 'multipart/x-zip' ||
    mimeType === '';
  return isZipExtension || isZipMime;
}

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
  r12Summary?: R12Summary | null;
  readError?: string | null;
}

export interface ClassifiedQueueCandidate<T = File> {
  id: string;
  file: T;
  status: 'queued' | 'skipped_duplicate' | 'rejected_size' | 'failed';
  reason?: string;
  sha256?: string | null;
  contentSha256?: string | null;
  v21BatchId?: string | null;
  v21CaseIds?: string[];
  v21CaseRawHashes?: string[];
  formatVersion?: string | null;
  r12Summary?: R12Summary | null;
}

/**
 * Classifies incoming upload files, deduplicating by outer SHA-256, canonical inner ZIP
 * content hash, and inner V21 case hashes rather than filename so distinct files like
 * `corpus (50).zip` are never falsely skipped.
 */
export function classifyIncomingFilesByHash<T>(
  candidates: IncomingHashCandidate<T>[],
  existingActiveHashes: Iterable<string>,
  maxBytes: number = MAX_UPLOAD_ZIP_BYTES,
  existingActiveContentHashes: Iterable<string> = [],
  existingActiveCaseRawHashes: Iterable<string> = []
): ClassifiedQueueCandidate<T>[] {
  const seenHashes = new Set<string>(existingActiveHashes);
  const seenContentHashes = new Set<string>(existingActiveContentHashes);
  const seenCaseRawHashes = new Set<string>(existingActiveCaseRawHashes);
  const seenBatchIds = new Set<string>();

  return candidates.map((cand) => {
    if (!isValidZipFileMeta(cand.name, cand.type)) {
      return {
        id: cand.id,
        file: cand.file,
        status: 'failed',
        reason: 'Invalid format (.zip only)',
      };
    }

    if (cand.size > maxBytes) {
      return {
        id: cand.id,
        file: cand.file,
        status: 'rejected_size',
        reason: 'Exceeds 5 MB limit',
      };
    }

    if (cand.readError) {
      return {
        id: cand.id,
        file: cand.file,
        status: 'failed',
        reason: `Could not read file (${cand.readError}). Save to Downloads and re-select.`,
      };
    }

    if (cand.validationError) {
      return {
        id: cand.id,
        file: cand.file,
        status: 'failed',
        reason: cand.validationError,
        sha256: cand.sha256,
        contentSha256: cand.contentSha256 ?? null,
        v21BatchId: cand.v21BatchId ?? null,
        v21CaseIds: cand.v21CaseIds ?? [],
        v21CaseRawHashes: cand.v21CaseRawHashes ?? [],
      };
    }

    if (cand.sha256 && seenHashes.has(cand.sha256)) {
      return {
        id: cand.id,
        file: cand.file,
        status: 'skipped_duplicate',
        reason: 'Duplicate file content (SHA-256)',
        sha256: cand.sha256,
        contentSha256: cand.contentSha256 ?? null,
        v21BatchId: cand.v21BatchId ?? null,
        v21CaseIds: cand.v21CaseIds ?? [],
        v21CaseRawHashes: cand.v21CaseRawHashes ?? [],
      };
    }

    if (cand.contentSha256 && seenContentHashes.has(cand.contentSha256)) {
      return {
        id: cand.id,
        file: cand.file,
        status: 'skipped_duplicate',
        reason: 'Duplicate inner archive data (matching ZIP contents)',
        sha256: cand.sha256,
        contentSha256: cand.contentSha256,
        v21BatchId: cand.v21BatchId ?? null,
        v21CaseIds: cand.v21CaseIds ?? [],
        v21CaseRawHashes: cand.v21CaseRawHashes ?? [],
      };
    }

    if (
      cand.v21CaseRawHashes &&
      cand.v21CaseRawHashes.length > 0 &&
      cand.v21CaseRawHashes.some((h) => seenCaseRawHashes.has(h))
    ) {
      return {
        id: cand.id,
        file: cand.file,
        status: 'skipped_duplicate',
        reason: 'Duplicate inner corpus case data in selection',
        sha256: cand.sha256,
        contentSha256: cand.contentSha256 ?? null,
        v21BatchId: cand.v21BatchId ?? null,
        v21CaseIds: cand.v21CaseIds ?? [],
        v21CaseRawHashes: cand.v21CaseRawHashes,
      };
    }

    if (
      cand.v21BatchId &&
      seenBatchIds.has(cand.v21BatchId.toLowerCase())
    ) {
      return {
        id: cand.id,
        file: cand.file,
        status: 'skipped_duplicate',
        reason: `Duplicate manifest batch_id ("${cand.v21BatchId}") — generate a unique batch_id per ZIP`,
        sha256: cand.sha256,
        contentSha256: cand.contentSha256 ?? null,
        v21BatchId: cand.v21BatchId,
        v21CaseIds: cand.v21CaseIds ?? [],
        v21CaseRawHashes: cand.v21CaseRawHashes ?? [],
      };
    }

    if (cand.sha256) seenHashes.add(cand.sha256);
    if (cand.contentSha256) seenContentHashes.add(cand.contentSha256);
    if (cand.v21BatchId) seenBatchIds.add(cand.v21BatchId.toLowerCase());
    if (cand.v21CaseRawHashes) {
      for (const h of cand.v21CaseRawHashes) {
        seenCaseRawHashes.add(h);
      }
    }

    return {
      id: cand.id,
      file: cand.file,
      status: 'queued',
      sha256: cand.sha256,
      contentSha256: cand.contentSha256 ?? null,
      v21BatchId: cand.v21BatchId ?? null,
      v21CaseIds: cand.v21CaseIds ?? [],
      v21CaseRawHashes: cand.v21CaseRawHashes ?? [],
      formatVersion: cand.r12Summary?.format_version ?? null,
      r12Summary: cand.r12Summary ?? null,
    };
  });
}

export function chunkArray<T>(items: T[], chunkSize: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

export function classifyUniqueViolationError(errorMessage: string): {
  status: 'skipped_duplicate' | 'failed';
  reason: string;
} {
  const lower = errorMessage.toLowerCase();
  if (lower.includes('duplicate_corpus_content_sha256') || lower.includes('content_sha256')) {
    return {
      status: 'skipped_duplicate',
      reason: 'Already uploaded (identical inner archive data)',
    };
  }
  if (lower.includes('duplicate_corpus_sha256')) {
    return {
      status: 'skipped_duplicate',
      reason: 'Already uploaded (exact file match)',
    };
  }
  if (lower.includes('original_filename')) {
    return {
      status: 'skipped_duplicate',
      reason: 'Duplicate filename (database constraint)',
    };
  }
  if (lower.includes('sha256')) {
    return {
      status: 'skipped_duplicate',
      reason: 'Duplicate file content (SHA-256)',
    };
  }
  return {
    status: 'failed',
    reason: errorMessage || 'Database unique constraint violation',
  };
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
        // Never skip r12.1-zip/1 validation on Retry Failed when r12Summary is absent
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
