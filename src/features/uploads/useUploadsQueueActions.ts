import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import {
  DELETE_BATCH_SIZE,
  runChunkedQualityAction,
  runChunkedTrainingAction,
  type ChunkedDeleteProgress,
} from '../../lib/bulkDelete';
import type { CorpusUpload, QualityStatus, TrainingStatus, UploadStatus } from '../../types/database';
import {
  postBulkQualityChunk,
  postBulkTrainingChunk,
  removeUpdatedIdsFromSet,
  requireBulkActionAccessToken,
} from './uploadsBulk.service';
import type { BulkActionMode } from './uploadsBulk.types';

export interface UseUploadsQueueActionsParams {
  canManageTraining: boolean;
  deleteProgress: ChunkedDeleteProgress | null;
  deleteAbortRef: MutableRefObject<AbortController | null>;
  setDeleteProgress: Dispatch<SetStateAction<ChunkedDeleteProgress | null>>;
  setBulkActionMode: Dispatch<SetStateAction<BulkActionMode>>;
  setIsCancellingDelete: Dispatch<SetStateAction<boolean>>;
  setUploads: Dispatch<SetStateAction<CorpusUpload[]>>;
  setSelectedIds: Dispatch<SetStateAction<SetStateAction<Set<string>> extends never ? never : Set<string>>>;
  fetchUploads: () => Promise<void>;
  onError: (msg: string | null) => void;
  onSuccess: (msg: string | null) => void;
  mapTrainingOptimisticRow: (
    row: CorpusUpload,
    trainingStatus: TrainingStatus,
    nowIso: string,
    mappedStatus: UploadStatus
  ) => CorpusUpload;
}

const createInitialProgress = (total: number): ChunkedDeleteProgress => ({
  processed: 0,
  total,
  deletedCount: 0,
  failedCount: 0,
  storageDeletedCount: 0,
  dbDeletedCount: 0,
});

export function useUploadsQueueActions({
  canManageTraining,
  deleteProgress,
  deleteAbortRef,
  setDeleteProgress,
  setBulkActionMode,
  setIsCancellingDelete,
  setUploads,
  setSelectedIds,
  fetchUploads,
  onError,
  onSuccess,
  mapTrainingOptimisticRow,
}: UseUploadsQueueActionsParams) {
  const runTrainingStatusIds = useCallback(
    async (targetIds: string[], trainingStatus: TrainingStatus) => {
      if (!canManageTraining || targetIds.length === 0 || deleteProgress) return;
      const controller = new AbortController();
      deleteAbortRef.current = controller;
      setBulkActionMode(
        trainingStatus === 'in_training'
          ? 'to_training'
          : trainingStatus === 'completed'
            ? 'mark_completed'
            : 'return_to_active'
      );
      setIsCancellingDelete(false);
      onError(null);
      onSuccess(null);
      setDeleteProgress(createInitialProgress(targetIds.length));

      try {
        const accessToken = await requireBulkActionAccessToken();
        const nowIso = new Date().toISOString();
        const mappedStatus: UploadStatus =
          trainingStatus === 'in_training'
            ? 'processing'
            : trainingStatus === 'completed'
              ? 'completed'
              : 'queued';

        const summary = await runChunkedTrainingAction(
          targetIds,
          (chunk) => postBulkTrainingChunk({ accessToken, chunk, trainingStatus }),
          {
            trainingStatus,
            chunkSize: DELETE_BATCH_SIZE,
            signal: controller.signal,
            onChunkComplete: (chunkUpdatedIds, progress) => {
              setDeleteProgress(progress);
              if (chunkUpdatedIds.length === 0) return;
              const updatedSet = new Set(chunkUpdatedIds.map((id) => id.toLowerCase()));
              setUploads((prev) =>
                prev.map((u) =>
                  updatedSet.has(u.id.toLowerCase())
                    ? mapTrainingOptimisticRow(u, trainingStatus, nowIso, mappedStatus)
                    : u
                )
              );
              setSelectedIds((prev) => removeUpdatedIdsFromSet(prev, updatedSet));
            },
          }
        );

        const count = summary.updatedIds.length;
        const actionVerb =
          trainingStatus === 'in_training'
            ? 'sent to Training'
            : trainingStatus === 'completed'
              ? 'marked Completed'
              : 'returned to Active';

        if (summary.cancelled) {
          onSuccess(
            count > 0
              ? `Cancelled after ${count} archive${count === 1 ? '' : 's'} ${actionVerb}.`
              : 'Training queue update cancelled.'
          );
        } else if (count > 0) {
          onSuccess(
            trainingStatus === 'in_training'
              ? `Sent ${count} archive${count === 1 ? '' : 's'} to the Training queue.`
              : trainingStatus === 'completed'
                ? `Marked ${count} archive${count === 1 ? '' : 's'} as Completed.`
                : `Returned ${count} archive${count === 1 ? '' : 's'} back to Active Corpus.`
          );
        }
        if (summary.failedIds.length > 0) {
          const previewErrors = summary.errors
            .slice(0, 3)
            .map((e) => `${e.id.slice(0, 8)}: ${e.reason}`)
            .join('; ');
          onError(
            `Skipped or failed ${summary.failedIds.length} item${summary.failedIds.length === 1 ? '' : 's'}${previewErrors ? ` (${previewErrors})` : ''}.`
          );
        }

        await fetchUploads();
      } catch (err) {
        console.error('Training queue update error:', err);
        onError(
          err instanceof Error ? err.message : 'Failed to update Training queue status.'
        );
      } finally {
        if (deleteAbortRef.current === controller) deleteAbortRef.current = null;
        setDeleteProgress(null);
        setBulkActionMode(null);
        setIsCancellingDelete(false);
      }
    },
    [
      canManageTraining,
      deleteProgress,
      deleteAbortRef,
      setBulkActionMode,
      setIsCancellingDelete,
      setDeleteProgress,
      fetchUploads,
      setUploads,
      setSelectedIds,
      onError,
      onSuccess,
      mapTrainingOptimisticRow,
    ]
  );

  const runQualityStatusIds = useCallback(
    async (
      targetIds: string[],
      options: {
        inQualityQueue: boolean | null;
        qualityStatus: QualityStatus | null;
        action?:
          | 'send_to_quality_check'
          | 'mark_quality_passed'
          | 'mark_needs_fix'
          | 'move_to_active'
          | 'quality_status';
      }
    ) => {
      if (!canManageTraining || targetIds.length === 0 || deleteProgress) return;
      const controller = new AbortController();
      deleteAbortRef.current = controller;
      setBulkActionMode(
        options.inQualityQueue === true
          ? 'to_quality_check'
          : options.inQualityQueue === false
            ? 'move_qc_to_active'
            : options.qualityStatus === 'quality_passed'
              ? 'mark_quality_passed'
              : 'mark_needs_fix'
      );
      setIsCancellingDelete(false);
      onError(null);
      onSuccess(null);
      setDeleteProgress(createInitialProgress(targetIds.length));

      try {
        const accessToken = await requireBulkActionAccessToken();
        const nowIso = new Date().toISOString();
        const endpointAction = options.action || 'quality_status';

        const summary = await runChunkedQualityAction(
          targetIds,
          (chunk) =>
            postBulkQualityChunk({
              accessToken,
              endpointAction,
              chunk,
              inQualityQueue: options.inQualityQueue,
              qualityStatus: options.qualityStatus,
            }),
          {
            inQualityQueue: options.inQualityQueue,
            qualityStatus: options.qualityStatus,
            chunkSize: DELETE_BATCH_SIZE,
            signal: controller.signal,
            onChunkComplete: (chunkUpdatedIds, progress) => {
              setDeleteProgress(progress);
              if (chunkUpdatedIds.length === 0) return;
              const updatedSet = new Set(chunkUpdatedIds.map((id) => id.toLowerCase()));
              setUploads((prev) =>
                prev.map((u) => {
                  if (!updatedSet.has(u.id.toLowerCase())) return u;
                  const nextInQueue =
                    options.inQualityQueue !== null
                      ? options.inQualityQueue
                      : Boolean(u.in_quality_queue);
                  const nextQStatus: QualityStatus =
                    options.qualityStatus ??
                    (nextInQueue
                      ? 'in_quality_check'
                      : u.quality_status === 'in_quality_check'
                        ? 'unchecked'
                        : u.quality_status ?? 'unchecked');
                  return {
                    ...u,
                    in_quality_queue: nextInQueue,
                    quality_status: nextQStatus,
                    quality_queued_at: nextInQueue ? u.quality_queued_at || nowIso : u.quality_queued_at,
                    quality_checked_at:
                      nextQStatus === 'quality_passed' || nextQStatus === 'needs_fix'
                        ? nowIso
                        : u.quality_checked_at,
                    training_status:
                      nextInQueue && u.training_status === 'in_training' ? 'none' : u.training_status,
                    status:
                      nextInQueue && u.training_status === 'in_training' && u.status === 'processing'
                        ? 'queued'
                        : u.status,
                  };
                })
              );
              if (options.inQualityQueue !== null) {
                setSelectedIds((prev) => removeUpdatedIdsFromSet(prev, updatedSet));
              }
            },
          }
        );

        const count = summary.updatedIds.length;
        if (summary.cancelled) {
          onSuccess(
            count > 0
              ? `Cancelled Quality Check update after ${count} archive${count === 1 ? '' : 's'}.`
              : 'Quality Check update cancelled.'
          );
        } else if (count > 0) {
          onSuccess(
            options.inQualityQueue === true
              ? `Sent ${count} archive${count === 1 ? '' : 's'} to Quality Check.`
              : options.inQualityQueue === false
                ? `Moved ${count} archive${count === 1 ? '' : 's'} back to Active Corpus.`
                : options.qualityStatus === 'quality_passed'
                  ? `Marked ${count} archive${count === 1 ? '' : 's'} as Quality Passed.`
                  : `Updated Quality Check status for ${count} archive${count === 1 ? '' : 's'}.`
          );
        }
        if (summary.failedIds.length > 0) {
          const previewErrors = summary.errors
            .slice(0, 3)
            .map((e) => `${e.id.slice(0, 8)}: ${e.reason}`)
            .join('; ');
          onError(
            `Skipped or failed ${summary.failedIds.length} item${summary.failedIds.length === 1 ? '' : 's'}${previewErrors ? ` (${previewErrors})` : ''}.`
          );
        }

        await fetchUploads();
      } catch (err) {
        console.error('Quality Check update error:', err);
        onError(
          err instanceof Error ? err.message : 'Failed to update Quality Check status.'
        );
      } finally {
        if (deleteAbortRef.current === controller) deleteAbortRef.current = null;
        setDeleteProgress(null);
        setBulkActionMode(null);
        setIsCancellingDelete(false);
      }
    },
    [
      canManageTraining,
      deleteProgress,
      deleteAbortRef,
      setBulkActionMode,
      setIsCancellingDelete,
      setDeleteProgress,
      fetchUploads,
      setUploads,
      setSelectedIds,
      onError,
      onSuccess,
    ]
  );

  const handleSendSingleToQualityCheck = useCallback(
    (id: string) => {
      void runQualityStatusIds([id], {
        inQualityQueue: true,
        qualityStatus: 'in_quality_check',
        action: 'send_to_quality_check',
      });
    },
    [runQualityStatusIds]
  );

  const handleMarkSingleQualityPassed = useCallback(
    (id: string) => {
      void runQualityStatusIds([id], {
        inQualityQueue: null,
        qualityStatus: 'quality_passed',
        action: 'mark_quality_passed',
      });
    },
    [runQualityStatusIds]
  );

  const handleMoveSingleQcToActive = useCallback(
    (id: string) => {
      void runQualityStatusIds([id], {
        inQualityQueue: false,
        qualityStatus: null,
        action: 'move_to_active',
      });
    },
    [runQualityStatusIds]
  );

  const handleSendSingleToTraining = useCallback(
    (id: string) => {
      void runTrainingStatusIds([id], 'in_training');
    },
    [runTrainingStatusIds]
  );

  const handleMarkSingleCompleted = useCallback(
    (id: string) => {
      void runTrainingStatusIds([id], 'completed');
    },
    [runTrainingStatusIds]
  );

  const handleReturnSingleToActive = useCallback(
    (id: string) => {
      void runTrainingStatusIds([id], 'none');
    },
    [runTrainingStatusIds]
  );

  return {
    runTrainingStatusIds,
    runQualityStatusIds,
    handleSendSingleToQualityCheck,
    handleMarkSingleQualityPassed,
    handleMoveSingleQcToActive,
    handleSendSingleToTraining,
    handleMarkSingleCompleted,
    handleReturnSingleToActive,
  };
}
