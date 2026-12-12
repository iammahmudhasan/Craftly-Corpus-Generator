// Back-compat re-export barrel; implementation lives in src/features/uploads/
export { ALLOWED_BUCKET_ZIP_MIMES, MAX_UPLOAD_ZIP_BYTES } from '../features/uploads/uploads.constants';
export {
  chunkArray,
  classifyIncomingFilesByHash,
  classifyUniqueViolationError,
  formatUploadFailureReason,
  isDatabaseOrGatewayTimeoutError,
  isTransientNetworkUploadError,
  isValidZipFileMeta,
  normalizeZipMimeType,
} from '../features/uploads/uploadDedupe.model';
export {
  computeBytesSha256Hex,
  createConcurrencyLimiter,
  prepareBatchQueueSnapshots,
  snapshotZipFileToMemory,
} from '../features/uploads/uploadSnapshot.service';
export type {
  BatchQueueSnapItem,
  ClassifiedQueueCandidate,
  IncomingHashCandidate,
} from '../features/uploads/uploads.types';
