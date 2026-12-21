import type { OversightSummary } from './uploads.types';

export const MAX_UPLOAD_ZIP_BYTES = 5242880; // 5 MB

/**
 * Accepted size of one uploaded corpus ZIP: 200–800 KB, where the audit of all 11,875
 * archives found 95% good ones (docs/decisions/0017-upload-size-range.md).
 */
export const MIN_CORPUS_ZIP_BYTES = 204800;
export const MAX_CORPUS_ZIP_BYTES = 819200;

export const ALLOWED_BUCKET_ZIP_MIMES = new Set([
  'application/zip',
  'application/x-zip-compressed',
  'application/octet-stream',
  'multipart/x-zip',
]);

export const DELETE_BATCH_SIZE = 25;
export const SERVER_PAGE_SIZE = 100;
export const MAX_BULK_SELECT_MATCHING = 5000;
export const MAX_DOWNLOAD_ALL_ARCHIVES = 2000;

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
