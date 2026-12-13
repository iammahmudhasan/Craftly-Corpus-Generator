import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  DELETE_BATCH_SIZE,
  runChunkedDelete,
  runChunkedTrashAction,
  type ChunkedDeleteProgress,
} from '../../lib/bulkDelete';
import type { CorpusUpload, TrainingStatus, UploadStatus } from '../../types/database';
import {
  postBulkDeleteChunk,
  postBulkTrashChunk,
  removeUpdatedIdsFromSet,
  requireBulkActionAccessToken,
} from './uploadsBulk.service';
import type { BulkActionMode } from './uploadsBulk.types';
import { useUploadsQueueActions } from './useUploadsQueueActions';

export interface UseUploadsBulkControllerParams {
  isAdmin: boolean;
  canManageTraining: boolean;
  userId?: string | null;
  selectedIds: Set<string>;
  setUploads: Dispatch<SetStateAction<CorpusUpload[]>>;
  setSelectedIds: Dispatch<SetStateAction<Set<string>>>;
  fetchUploads: () => Promise<void>;
  onError: (msg: string | null) => void;
  onSuccess: (msg: string | null) => void;
  drainSerialAlignment: (token: string) => Promise<void>;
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

export function useUploadsBulkController({
  isAdmin,
  canManageTraining,
  userId,
  selectedIds,
  setUploads,
  setSelectedIds,
  fetchUploads,
  onError,
  onSuccess,
  drainSerialAlignment,
  mapTrainingOptimisticRow,
}: UseUploadsBulkControllerParams) {
  const [pendingPermanentDeleteIds, setPendingPermanentDeleteIds] = useState<string[] | null>(
    null
  );
  const [deleteProgress, setDeleteProgress] = useState<ChunkedDeleteProgress | null>(null);
  const [bulkActionMode, setBulkActionMode] = useState<BulkActionMode>(null);
  const [isCancellingDelete, setIsCancellingDelete] = useState(false);
  const deleteAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      deleteAbortRef.current?.abort();
    };
  }, []);

  const handleCancelBulkDelete = useCallback(() => {
    if (!deleteProgress || isCancellingDelete) return;
    setIsCancellingDelete(true);
    deleteAbortRef.current?.abort();
  }, [deleteProgress, isCancellingDelete]);

  const queueActions = useUploadsQueueActions({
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
  });

  const runTrashOrRestoreIds = useCallback(
    async (targetIds: string[], isTrashed: boolean) => {
      if (!isAdmin || targetIds.length === 0 || deleteProgress) return;
      const controller = new AbortController();
      deleteAbortRef.current = controller;
      setBulkActionMode(isTrashed ? 'trash' : 'restore');
      setIsCancellingDelete(false);
      onError(null);
      onSuccess(null);
      setDeleteProgress(createInitialProgress(targetIds.length));

      try {
        const accessToken = await requireBulkActionAccessToken();
        const nowIso = new Date().toISOString();
        let remainingStorageAlignment = 0;

        const summary = await runChunkedTrashAction(
          targetIds,
          async (chunk) => {
            const res = await postBulkTrashChunk({ accessToken, isTrashed, chunk });
            remainingStorageAlignment = res.remainingNonCanonical;
            return res;
          },
          {
            isTrashed,
            chunkSize: DELETE_BATCH_SIZE,
            signal: controller.signal,
            onChunkComplete: (chunkUpdatedIds, progress) => {
              setDeleteProgress(progress);
              if (chunkUpdatedIds.length === 0) return;
              const updatedSet = new Set(chunkUpdatedIds.map((id) => id.toLowerCase()));
              setUploads((prev) =>
                prev.map((u) =>
                  updatedSet.has(u.id.toLowerCase())
                    ? {
                        ...u,
                        is_trashed: isTrashed,
                        trashed_at: isTrashed ? nowIso : null,
                        trashed_by: isTrashed ? userId ?? null : null,
                      }
                    : u
                )
              );
              setSelectedIds((prev) => removeUpdatedIdsFromSet(prev, updatedSet));
            },
          }
        );

        const count = summary.updatedIds.length;
        if (summary.cancelled) {
          onSuccess(
            count > 0
              ? `Cancelled after ${isTrashed ? 'moving' : 'restoring'} ${count} archive${count === 1 ? '' : 's'} ${isTrashed ? 'to Trash' : 'back to Active Corpus'}.`
              : `${isTrashed ? 'Move to Trash' : 'Restore'} cancelled.`
          );
        } else if (count > 0) {
          onSuccess(
            isTrashed
              ? `Moved ${count} archive${count === 1 ? '' : 's'} to Trash. Storage .zip files remain preserved for review or restore.`
              : `Restored ${count} archive${count === 1 ? '' : 's'} back to Active Corpus.`
          );
        }
        if (summary.failedIds.length > 0) {
          const previewErrors = summary.errors
            .slice(0, 3)
            .map((e) => `${e.id.slice(0, 8)}: ${e.reason}`)
            .join('; ');
          onError(
            `Failed to ${isTrashed ? 'move to Trash' : 'restore'} ${summary.failedIds.length} item${summary.failedIds.length === 1 ? '' : 's'}${previewErrors ? ` (${previewErrors})` : ''}.`
          );
        }

        await fetchUploads();
        if (remainingStorageAlignment > 0 && !controller.signal.aborted) {
          void drainSerialAlignment(accessToken).then(() => fetchUploads());
        }
      } catch (err) {
        console.error('Trash/Restore error:', err);
        onError(
          err instanceof Error
            ? err.message
            : `Failed to ${isTrashed ? 'move to Trash' : 'restore'} archives.`
        );
      } finally {
        if (deleteAbortRef.current === controller) deleteAbortRef.current = null;
        setDeleteProgress(null);
        setBulkActionMode(null);
        setIsCancellingDelete(false);
      }
    },
    [
      isAdmin,
      deleteProgress,
      fetchUploads,
      userId,
      setUploads,
      setSelectedIds,
      onError,
      onSuccess,
      drainSerialAlignment,
    ]
  );

  const handleConfirmBulkDelete = useCallback(async () => {
    if (!isAdmin) return;
    const targetIds = pendingPermanentDeleteIds ?? Array.from(selectedIds);
    if (targetIds.length === 0 || deleteProgress) return;

    const controller = new AbortController();
    deleteAbortRef.current = controller;
    setPendingPermanentDeleteIds(null);
    setBulkActionMode('delete');
    setIsCancellingDelete(false);
    onError(null);
    onSuccess(null);
    setDeleteProgress(createInitialProgress(targetIds.length));

    try {
      const accessToken = await requireBulkActionAccessToken();
      let remainingStorageAlignment = 0;
      const summary = await runChunkedDelete(
        targetIds,
        async (chunk) => {
          const res = await postBulkDeleteChunk({ accessToken, chunk });
          remainingStorageAlignment = res.remainingNonCanonical;
          return res;
        },
        {
          chunkSize: DELETE_BATCH_SIZE,
          signal: controller.signal,
          onChunkComplete: (chunkDeletedIds, progress) => {
            setDeleteProgress(progress);
            if (chunkDeletedIds.length === 0) return;
            const removedSet = new Set(chunkDeletedIds.map((id) => id.toLowerCase()));
            setUploads((prev) => prev.filter((u) => !removedSet.has(u.id.toLowerCase())));
            setSelectedIds((prev) => removeUpdatedIdsFromSet(prev, removedSet));
          },
        }
      );

      if (summary.cancelled) {
        onSuccess(
          summary.deletedIds.length > 0
            ? `Cancelled permanent deletion after removing ${summary.deletedIds.length} archive${summary.deletedIds.length === 1 ? '' : 's'} (${summary.storageDeletedCount} storage object${summary.storageDeletedCount === 1 ? '' : 's'}, ${summary.dbDeletedCount} database row${summary.dbDeletedCount === 1 ? '' : 's'}).`
            : 'Permanent deletion cancelled.'
        );
      } else if (summary.deletedIds.length > 0) {
        onSuccess(
          `Permanently deleted ${summary.deletedIds.length} archive${summary.deletedIds.length === 1 ? '' : 's'} (${summary.storageDeletedCount} storage object${summary.storageDeletedCount === 1 ? '' : 's'}, ${summary.dbDeletedCount} database row${summary.dbDeletedCount === 1 ? '' : 's'}).`
        );
      }
      if (summary.failedIds.length > 0) {
        const previewErrors = summary.errors
          .slice(0, 3)
          .map((e) => `${e.id.slice(0, 8)}: ${e.reason}`)
          .join('; ');
        onError(
          `Failed to delete ${summary.failedIds.length} item${summary.failedIds.length === 1 ? '' : 's'}${previewErrors ? ` (${previewErrors})` : ''}.`
        );
      }

      await fetchUploads();
      if (remainingStorageAlignment > 0 && !controller.signal.aborted) {
        void drainSerialAlignment(accessToken).then(() => fetchUploads());
      }
    } catch (err) {
      console.error('Bulk delete error:', err);
      onError(err instanceof Error ? err.message : 'Bulk delete failed.');
    } finally {
      if (deleteAbortRef.current === controller) deleteAbortRef.current = null;
      setDeleteProgress(null);
      setBulkActionMode(null);
      setIsCancellingDelete(false);
    }
  }, [
    isAdmin,
    pendingPermanentDeleteIds,
    selectedIds,
    deleteProgress,
    fetchUploads,
    setUploads,
    setSelectedIds,
    onError,
    onSuccess,
    drainSerialAlignment,
  ]);

  const handleMoveSingleToTrash = useCallback(
    (id: string) => {
      void runTrashOrRestoreIds([id], true);
    },
    [runTrashOrRestoreIds]
  );

  const handleRestoreSingle = useCallback(
    (id: string) => {
      void runTrashOrRestoreIds([id], false);
    },
    [runTrashOrRestoreIds]
  );

  const handleDeleteForeverSingle = useCallback(
    (id: string) => {
      if (!isAdmin) return;
      setPendingPermanentDeleteIds([id]);
    },
    [isAdmin]
  );

  return {
    pendingPermanentDeleteIds,
    setPendingPermanentDeleteIds,
    deleteProgress,
    bulkActionMode,
    isCancellingDelete,
    handleCancelBulkDelete,
    runTrashOrRestoreIds,
    handleConfirmBulkDelete,
    handleMoveSingleToTrash,
    handleRestoreSingle,
    handleDeleteForeverSingle,
    ...queueActions,
  };
}
