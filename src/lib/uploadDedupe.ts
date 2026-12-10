import { inspectZipContentBytes } from './zipContentInspect';

export const MAX_UPLOAD_ZIP_BYTES = 256000; // 250 KB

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
  readError: string | null;
}> {
  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const [sha256, fingerprint] = await Promise.all([
      computeBytesSha256Hex(bytes).catch(() => null),
      inspectZipContentBytes(bytes).catch(() => ({
        contentSha256: null,
        v21BatchId: null,
        v21CaseIds: [] as string[],
        v21CaseRawHashes: [] as string[],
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
      v21BatchId: fingerprint.v21BatchId,
      v21CaseIds: fingerprint.v21CaseIds,
      v21CaseRawHashes: fingerprint.v21CaseRawHashes,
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
        reason: 'Exceeds 250 KB limit',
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

    if (cand.sha256) seenHashes.add(cand.sha256);
    if (cand.contentSha256) seenContentHashes.add(cand.contentSha256);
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
