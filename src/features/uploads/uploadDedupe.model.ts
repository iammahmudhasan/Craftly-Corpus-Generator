import { ALLOWED_BUCKET_ZIP_MIMES, MAX_UPLOAD_ZIP_BYTES } from './uploads.constants';
import { corpusSizeRefusal } from './uploadSize.model';
import type { ClassifiedQueueCandidate, IncomingHashCandidate } from './uploads.types';

/**
 * Maps mobile/OS-specific MIME types to a MIME accepted by the `corpus-archives`
 * Storage bucket so uploads never fail with 415.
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

/** Identifies transient browser or fetch network failures eligible for retry. */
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

/** Detects Supabase gateway/database timeout error messages or 522/544 statuses. */
export function isDatabaseOrGatewayTimeoutError(message: string | null | undefined): boolean {
  const lower = String(message || '').toLowerCase();
  return (
    lower.includes('connection to the database timed out') ||
    lower.includes('database insert timed out') ||
    lower.includes('database insert retry timed out') ||
    lower.includes('batch database commit timed out') ||
    lower.includes('statement timeout') ||
    lower.includes('lock timeout') ||
    lower.includes('storage upload timed out') ||
    /\b(522|544)\b/.test(lower)
  );
}

/** Appends actionable troubleshooting guidance to transient/timeout upload errors. */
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

/** Validates extension or MIME metadata for `.zip` selection filtering. */
export function isValidZipFileMeta(name: string, mimeType: string): boolean {
  const isZipExtension = name.toLowerCase().endsWith('.zip');
  const isZipMime =
    mimeType === 'application/zip' ||
    mimeType === 'application/x-zip-compressed' ||
    mimeType === 'multipart/x-zip' ||
    mimeType === '';
  return isZipExtension || isZipMime;
}

/**
 * Classifies incoming upload files, deduplicating by outer SHA-256, canonical inner ZIP
 * content hash, and inner case hashes rather than filename.
 */
export function classifyIncomingFilesByHash<T>(
  candidates: IncomingHashCandidate<T>[],
  existingActiveHashes: Iterable<string>,
  maxBytes: number = MAX_UPLOAD_ZIP_BYTES,
  existingActiveContentHashes: Iterable<string> = [],
  existingActiveCaseRawHashes: Iterable<string> = [],
  existingActiveBatchIds: Iterable<string> = [],
  minBytes = 0
): ClassifiedQueueCandidate<T>[] {
  const seenHashes = new Set<string>(existingActiveHashes);
  const seenContentHashes = new Set<string>(existingActiveContentHashes);
  const seenCaseRawHashes = new Set<string>(existingActiveCaseRawHashes);
  const seenBatchIds = new Set<string>(existingActiveBatchIds);

  return candidates.map((cand) => {
    if (!isValidZipFileMeta(cand.name, cand.type)) {
      return { id: cand.id, file: cand.file, status: 'failed', reason: 'Invalid format (.zip only)' };
    }
    const sizeReason = corpusSizeRefusal(cand.size, minBytes, maxBytes);
    if (sizeReason) {
      return { id: cand.id, file: cand.file, status: 'rejected_size', reason: sizeReason };
    }
    if (cand.readError) {
      return {
        id: cand.id,
        file: cand.file,
        status: 'failed',
        reason: `Could not read file (${cand.readError}). Save to Downloads and re-select.`,
        failureKind: 'system',
      };
    }

    const baseHashes = {
      sha256: cand.sha256,
      contentSha256: cand.contentSha256 ?? null,
      v21BatchId: cand.v21BatchId ?? null,
      v21CaseIds: cand.v21CaseIds ?? [],
      v21CaseRawHashes: cand.v21CaseRawHashes ?? [],
      checker: cand.checker ?? null,
    };

    if (cand.validationError) {
      return { id: cand.id, file: cand.file, status: 'failed', reason: cand.validationError, failureKind: 'content', problems: cand.problems, ...baseHashes };
    }
    if (cand.sha256 && seenHashes.has(cand.sha256)) {
      return {
        id: cand.id,
        file: cand.file,
        status: 'skipped_duplicate',
        reason: 'Duplicate file content (SHA-256)',
        ...baseHashes,
      };
    }
    if (cand.contentSha256 && seenContentHashes.has(cand.contentSha256)) {
      return {
        id: cand.id,
        file: cand.file,
        status: 'skipped_duplicate',
        reason: 'Duplicate inner archive data (matching ZIP contents)',
        ...baseHashes,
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
        ...baseHashes,
      };
    }
    if (cand.v21BatchId && seenBatchIds.has(cand.v21BatchId.toLowerCase())) {
      return {
        id: cand.id,
        file: cand.file,
        status: 'skipped_duplicate',
        reason: `Duplicate manifest batch_id ("${cand.v21BatchId}") — generate a unique batch_id per ZIP`,
        ...baseHashes,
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
      ...baseHashes,
      formatVersion: cand.r12Summary?.format_version ?? null,
      r12Summary: cand.r12Summary ?? null,
    };
  });
}

/** Splits an array into fixed-size chunks. */
export function chunkArray<T>(items: T[], chunkSize: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

/** Maps Postgres unique constraint error messages to duplicate-skip vs failure statuses. */
export function classifyUniqueViolationError(errorMessage: string): {
  status: 'skipped_duplicate' | 'failed';
  reason: string;
} {
  const lower = errorMessage.toLowerCase();
  if (lower.includes('duplicate_corpus_content_sha256') || lower.includes('content_sha256')) {
    return { status: 'skipped_duplicate', reason: 'Already uploaded (identical inner archive data)' };
  }
  if (lower.includes('duplicate_corpus_sha256')) {
    return { status: 'skipped_duplicate', reason: 'Already uploaded (exact file match)' };
  }
  if (lower.includes('original_filename')) {
    return { status: 'skipped_duplicate', reason: 'Duplicate filename (database constraint)' };
  }
  if (lower.includes('sha256')) {
    return { status: 'skipped_duplicate', reason: 'Duplicate file content (SHA-256)' };
  }
  return { status: 'failed', reason: errorMessage || 'Database unique constraint violation' };
}
