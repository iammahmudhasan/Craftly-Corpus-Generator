import type { QualityStatus, TrainingStatus } from '../../types/database';
import { DELETE_BATCH_SIZE } from './uploads.constants';
import type {
  ChunkedDeleteProgress,
  DeleteBatchApiResponse,
  QualityStatusBatchApiResponse,
  TrainingStatusBatchApiResponse,
  TrashBatchApiResponse,
} from './uploads.types';
import { chunkIds } from './uploadsTable.model';

async function executeChunkedLoop<
  TBatch extends { failedIds?: string[]; errors?: { id: string; reason: string }[] }
>(
  uploadIds: string[],
  batchFn: (chunk: string[]) => Promise<TBatch>,
  options: {
    chunkSize?: number;
    signal?: AbortSignal;
    failureLabel: string;
    onBatchProcessed: (res: TBatch, chunk: string[], state: { processed: number; total: number }) => void;
    onBatchError: (chunk: string[], message: string, state: { processed: number; total: number }) => void;
  }
): Promise<{ cancelled: boolean }> {
  const chunks = chunkIds(uploadIds, options.chunkSize ?? DELETE_BATCH_SIZE);
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  let processed = 0;
  let cancelled = false;

  for (const chunk of chunks) {
    if (options.signal?.aborted) {
      cancelled = true;
      break;
    }
    try {
      const res = await batchFn(chunk);
      processed += chunk.length;
      options.onBatchProcessed(res, chunk, { processed, total });
      if (options.signal?.aborted) {
        cancelled = true;
        break;
      }
    } catch (err) {
      if (options.signal?.aborted) {
        cancelled = true;
        break;
      }
      const msg = err instanceof Error ? err.message : options.failureLabel;
      processed += chunk.length;
      options.onBatchError(chunk, msg, { processed, total });
    }
  }

  return { cancelled };
}

interface UpdateBatchShape {
  updatedIds: string[];
  failedIds: string[];
  updatedCount: number;
  indexBatchesUpdatedCount?: number;
  errors: { id: string; reason: string }[];
}

async function runChunkedUpdateAction<TBatch extends UpdateBatchShape>(
  uploadIds: string[],
  batchFn: (chunk: string[]) => Promise<TBatch>,
  options: {
    chunkSize?: number;
    signal?: AbortSignal;
    failureLabel: string;
    onChunkComplete?: (chunkUpdatedIds: string[], progress: ChunkedDeleteProgress) => void;
  }
) {
  const updatedIds: string[] = [];
  const failedIds: string[] = [];
  const errors: { id: string; reason: string }[] = [];
  let updatedCount = 0;
  let indexBatchesUpdatedCount = 0;

  const { cancelled } = await executeChunkedLoop(uploadIds, batchFn, {
    chunkSize: options.chunkSize,
    signal: options.signal,
    failureLabel: options.failureLabel,
    onBatchProcessed(res, _chunk, { processed, total }) {
      const chunkUpdated = res.updatedIds || [];
      updatedIds.push(...chunkUpdated);
      failedIds.push(...(res.failedIds || []));
      errors.push(...(res.errors || []));
      updatedCount += Number(res.updatedCount || 0);
      indexBatchesUpdatedCount += Number(res.indexBatchesUpdatedCount || 0);
      options.onChunkComplete?.(chunkUpdated, {
        processed,
        total,
        deletedCount: updatedIds.length,
        failedCount: failedIds.length,
        storageDeletedCount: 0,
        dbDeletedCount: updatedCount,
      });
    },
    onBatchError(chunk, msg, { processed, total }) {
      for (const id of chunk) {
        failedIds.push(id);
        errors.push({ id, reason: msg });
      }
      options.onChunkComplete?.([], {
        processed,
        total,
        deletedCount: updatedIds.length,
        failedCount: failedIds.length,
        storageDeletedCount: 0,
        dbDeletedCount: updatedCount,
      });
    },
  });

  return {
    ok: !cancelled && failedIds.length === 0,
    cancelled,
    updatedIds,
    failedIds,
    updatedCount,
    indexBatchesUpdatedCount,
    errors,
  };
}

/** Moves uploads to or from trash in bounded chunks with progress callbacks. */
export async function runChunkedTrashAction(
  uploadIds: string[],
  trashBatchFn: (chunk: string[]) => Promise<TrashBatchApiResponse>,
  options: {
    isTrashed: boolean;
    chunkSize?: number;
    signal?: AbortSignal;
    onChunkComplete?: (chunkUpdatedIds: string[], progress: ChunkedDeleteProgress) => void;
  }
): Promise<TrashBatchApiResponse> {
  const res = await runChunkedUpdateAction(uploadIds, trashBatchFn, {
    chunkSize: options.chunkSize,
    signal: options.signal,
    failureLabel: 'Batch trash update request failed',
    onChunkComplete: options.onChunkComplete,
  });
  return { ...res, isTrashed: options.isTrashed };
}

/** Updates training queue statuses across bounded chunks. */
export async function runChunkedTrainingAction(
  uploadIds: string[],
  trainingBatchFn: (chunk: string[]) => Promise<TrainingStatusBatchApiResponse>,
  options: {
    trainingStatus: TrainingStatus;
    chunkSize?: number;
    signal?: AbortSignal;
    onChunkComplete?: (chunkUpdatedIds: string[], progress: ChunkedDeleteProgress) => void;
  }
): Promise<TrainingStatusBatchApiResponse> {
  const { indexBatchesUpdatedCount: _ignored, ...res } = await runChunkedUpdateAction(
    uploadIds,
    trainingBatchFn,
    {
      chunkSize: options.chunkSize,
      signal: options.signal,
      failureLabel: 'Batch training status update request failed',
      onChunkComplete: options.onChunkComplete,
    }
  );
  return { ...res, trainingStatus: options.trainingStatus };
}

/** Updates quality-check queue membership and statuses across bounded chunks. */
export async function runChunkedQualityAction(
  uploadIds: string[],
  qualityBatchFn: (chunk: string[]) => Promise<QualityStatusBatchApiResponse>,
  options: {
    inQualityQueue: boolean | null;
    qualityStatus: QualityStatus | null;
    chunkSize?: number;
    signal?: AbortSignal;
    onChunkComplete?: (chunkUpdatedIds: string[], progress: ChunkedDeleteProgress) => void;
  }
): Promise<QualityStatusBatchApiResponse> {
  const { indexBatchesUpdatedCount: _ignored, ...res } = await runChunkedUpdateAction(
    uploadIds,
    qualityBatchFn,
    {
      chunkSize: options.chunkSize,
      signal: options.signal,
      failureLabel: 'Batch Quality Check update request failed',
      onChunkComplete: options.onChunkComplete,
    }
  );
  return { ...res, inQualityQueue: options.inQualityQueue, qualityStatus: options.qualityStatus };
}

/** Permanently deletes upload records and storage objects in bounded chunks. */
export async function runChunkedDelete(
  uploadIds: string[],
  deleteBatchFn: (chunk: string[]) => Promise<DeleteBatchApiResponse>,
  options: {
    chunkSize?: number;
    signal?: AbortSignal;
    onChunkComplete?: (chunkDeletedIds: string[], progress: ChunkedDeleteProgress) => void;
  } = {}
): Promise<DeleteBatchApiResponse> {
  const deletedIds: string[] = [];
  const failedIds: string[] = [];
  const errors: { id: string; reason: string }[] = [];
  let storageDeletedCount = 0;
  let dbDeletedCount = 0;
  let indexBatchesDeletedCount = 0;

  const { cancelled } = await executeChunkedLoop(uploadIds, deleteBatchFn, {
    chunkSize: options.chunkSize,
    signal: options.signal,
    failureLabel: 'Batch delete request failed',
    onBatchProcessed(res, _chunk, { processed, total }) {
      const chunkDeleted = res.deletedIds || [];
      deletedIds.push(...chunkDeleted);
      failedIds.push(...(res.failedIds || []));
      errors.push(...(res.errors || []));
      storageDeletedCount += Number(res.storageDeletedCount || 0);
      dbDeletedCount += Number(res.dbDeletedCount || 0);
      indexBatchesDeletedCount += Number(res.indexBatchesDeletedCount || 0);
      options.onChunkComplete?.(chunkDeleted, {
        processed,
        total,
        deletedCount: deletedIds.length,
        failedCount: failedIds.length,
        storageDeletedCount,
        dbDeletedCount,
      });
    },
    onBatchError(chunk, msg, { processed, total }) {
      for (const id of chunk) {
        failedIds.push(id);
        errors.push({ id, reason: msg });
      }
      options.onChunkComplete?.([], {
        processed,
        total,
        deletedCount: deletedIds.length,
        failedCount: failedIds.length,
        storageDeletedCount,
        dbDeletedCount,
      });
    },
  });

  return {
    ok: !cancelled && failedIds.length === 0,
    cancelled,
    deletedIds,
    failedIds,
    storageDeletedCount,
    dbDeletedCount,
    indexBatchesDeletedCount,
    errors,
  };
}
