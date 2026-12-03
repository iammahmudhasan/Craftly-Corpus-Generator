export const MAX_UPLOAD_ZIP_BYTES = 204800; // 200 KB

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
}

export interface ClassifiedQueueCandidate<T = File> {
  id: string;
  file: T;
  status: 'queued' | 'skipped_duplicate' | 'rejected_size' | 'failed';
  reason?: string;
  sha256?: string | null;
}

/**
 * Classifies incoming upload files, deduplicating strictly by SHA-256 content hash
 * rather than filename so distinct files like `corpus (50).zip` are never falsely skipped.
 */
export function classifyIncomingFilesByHash<T>(
  candidates: IncomingHashCandidate<T>[],
  existingActiveHashes: Iterable<string>,
  maxBytes: number = MAX_UPLOAD_ZIP_BYTES
): ClassifiedQueueCandidate<T>[] {
  const seenHashes = new Set<string>(existingActiveHashes);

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
        reason: 'Exceeds 200 KB limit',
      };
    }

    if (cand.sha256 && seenHashes.has(cand.sha256)) {
      return {
        id: cand.id,
        file: cand.file,
        status: 'skipped_duplicate',
        reason: 'Duplicate file content (SHA-256)',
        sha256: cand.sha256,
      };
    }

    if (cand.sha256) {
      seenHashes.add(cand.sha256);
    }

    return {
      id: cand.id,
      file: cand.file,
      status: 'queued',
      sha256: cand.sha256,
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
