import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  applyChunkPreparationPatches,
  applyServerDuplicateResults,
  collectReadyItemsForDuplicateCheck,
  computeQueueCounts,
  filterQueueItems,
  keepIncompleteQueueItems,
  markQueuedItemsCancelled,
  resetRetryableQueueItems,
} from './uploadZone.model';
import {
  buildProvisionalQueueItems,
  createPipelinedServerDuplicateChecker,
  streamPrepareQueueItems,
} from './uploadDuplicate.service';
import { holdAppReload } from '../appUpdate';
import { sharedUploadCapacity } from './uploadBackpressure.service';
import { executeUploadPipeline } from './uploadPipeline.service';
import { useUploadFailureReporter } from './useUploadDiagnosticsController';
import type { QueueFilterTab, QueueItem, UploadQueueConfig } from './uploadZone.types';

/** Controller hook managing file queueing, preflight dedupe, cancel/retry actions, and auto-reset. */
export function useUploadQueue(params: {
  onUploadSuccess?: () => void;
  config: UploadQueueConfig;
}) {
  const { onUploadSuccess, config } = params;
  const { user, profile, isProfileLoading } = useAuth();
  const isAdmin =
    !(isProfileLoading && !profile) &&
    String(profile?.role || '').trim().toLowerCase() === 'admin';

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [queueFilter, setQueueFilter] = useState<QueueFilterTab>('all');
  const [showAllItems, setShowAllItems] = useState(false);

  const [isUploading, setIsUploading] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isCheckingDuplicates, setIsCheckingDuplicates] = useState(false);
  const [prepProgress, setPrepProgress] = useState<{ done: number; total: number } | null>(null);
  const [finalizingCount, setFinalizingCount] = useState(0);
  const [consecutiveFailureBurst, setConsecutiveFailureBurst] = useState(0);
  const [batchCompleted, setBatchCompleted] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const autoResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelRequestedRef = useRef(false);
  const uploadAbortControllerRef = useRef<AbortController | null>(null);
  const queueRef = useRef<QueueItem[]>(queue);
  queueRef.current = queue;
  const clearEpochRef = useRef(0);
  const pendingPatchesRef = useRef<Map<string, Partial<QueueItem>>>(new Map());
  const patchFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelAutoReset = useCallback(() => {
    if (autoResetTimerRef.current) {
      clearTimeout(autoResetTimerRef.current);
      autoResetTimerRef.current = null;
    }
  }, []);

  const addFilesToQueue = useCallback(
    async (fileList: FileList | File[]) => {
      cancelAutoReset();
      setBatchCompleted(false);
      setGlobalError(null);
      const incoming = Array.from(fileList);
      if (incoming.length === 0) return;

      const epochAtStart = clearEpochRef.current;
      const existingSnapshot = queueRef.current;
      const provisional = buildProvisionalQueueItems(incoming, config.maxFileSizeBytes, config.minFileSizeBytes);
      const provisionalById = new Map(provisional.map((p) => [p.id, p]));
      setQueue((prev) => [...prev, ...provisional]);

      const validCount = provisional.filter((p) => p.status === 'queued').length;
      if (validCount === 0) return;

      if (user) void sharedUploadCapacity();
      setIsCheckingDuplicates(true);
      setPrepProgress({ done: 0, total: validCount });
      const dupChecker = createPipelinedServerDuplicateChecker({
        userPresent: Boolean(user),
        chunkSize: config.duplicateCheckChunkSize,
        duplicateCheckRpcName: config.duplicateCheckRpcName,
        contentHashField: config.contentHashField,
        isCancelled: () => clearEpochRef.current !== epochAtStart,
        onChunkChecked: (checkedIds, dupMap, checkFailed) => {
          setQueue((prev) =>
            applyServerDuplicateResults(prev, checkedIds, dupMap, checkFailed)
          );
        },
      });

      try {
        await streamPrepareQueueItems({
          provisionalItems: provisional,
          existingQueueSnapshot: existingSnapshot,
          maxFileSizeBytes: config.maxFileSizeBytes,
          snapshotFile: config.snapshotFile,
          isCancelled: () => clearEpochRef.current !== epochAtStart,
          onProgress: (done, total) => {
            if (clearEpochRef.current === epochAtStart) {
              setPrepProgress({ done, total });
            }
          },
          onChunkReady: (patches, done, total) => {
            if (clearEpochRef.current !== epochAtStart) return;
            setPrepProgress({ done, total });
            setQueue((prev) => applyChunkPreparationPatches(prev, patches));
            dupChecker.enqueue(collectReadyItemsForDuplicateCheck(provisionalById, patches));
          },
        });
        if (clearEpochRef.current !== epochAtStart) return;
        setPrepProgress(null);
        await dupChecker.finish();
      } finally {
        if (clearEpochRef.current === epochAtStart) {
          setPrepProgress(null);
          setIsCheckingDuplicates(false);
        }
      }
    },
    [cancelAutoReset, config, user]
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        void addFilesToQueue(e.dataTransfer.files);
      }
    },
    [addFilesToQueue]
  );

  const flushPendingPatches = useCallback(() => {
    if (patchFlushTimerRef.current) {
      clearTimeout(patchFlushTimerRef.current);
      patchFlushTimerRef.current = null;
    }
    const pending = pendingPatchesRef.current;
    if (pending.size === 0) return;
    const batch = new Map(pending);
    pending.clear();
    setQueue((prev) =>
      prev.map((item) => {
        const patch = batch.get(item.id);
        return patch ? { ...item, ...patch } : item;
      })
    );
  }, []);

  const updateItem = (id: string, patch: Partial<QueueItem>) => {
    const existing = pendingPatchesRef.current.get(id);
    pendingPatchesRef.current.set(id, existing ? { ...existing, ...patch } : patch);
    if (!patchFlushTimerRef.current) {
      patchFlushTimerRef.current = setTimeout(flushPendingPatches, 32);
    }
  };

  const updateItemsBatch = (patches: Map<string, Partial<QueueItem>>) => {
    if (patches.size === 0) return;
    for (const [id, patch] of patches.entries()) {
      const existing = pendingPatchesRef.current.get(id);
      pendingPatchesRef.current.set(id, existing ? { ...existing, ...patch } : patch);
    }
    flushPendingPatches();
  };

  const removeQueueItem = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const clearCompleted = () => {
    cancelAutoReset();
    setBatchCompleted(false);
    setConsecutiveFailureBurst(0);
    setQueue(keepIncompleteQueueItems);
    setShowAllItems(false);
  };

  const clearAllQueue = () => {
    if (isUploading) return;
    clearEpochRef.current += 1;
    if (patchFlushTimerRef.current) {
      clearTimeout(patchFlushTimerRef.current);
      patchFlushTimerRef.current = null;
    }
    pendingPatchesRef.current.clear();
    cancelAutoReset();
    setBatchCompleted(false);
    setConsecutiveFailureBurst(0);
    setPrepProgress(null);
    setIsCheckingDuplicates(false);
    setQueue([]);
    setGlobalError(null);
    setQueueFilter('all');
    setShowAllItems(false);
  };

  // A new deploy must not reload the tab while files are on screen; holdAppReload counts this queue.
  const queueOnScreen = queue.length > 0 || isUploading;
  useEffect(() => {
    if (!queueOnScreen) return;
    holdAppReload(true);
    return () => holdAppReload(false);
  }, [queueOnScreen]);

  const handleCancelUpload = useCallback(() => {
    if (!isUploading) return;
    cancelRequestedRef.current = true;
    setIsCancelling(true);
    uploadAbortControllerRef.current?.abort();
    setQueue(markQueuedItemsCancelled);
  }, [isUploading]);

  const runBatch = async (itemsToRun: QueueItem[]) => {
    if (!user || itemsToRun.length === 0) return;

    cancelAutoReset();
    cancelRequestedRef.current = false;
    const abortController = new AbortController();
    uploadAbortControllerRef.current = abortController;
    setIsCancelling(false);
    setConsecutiveFailureBurst(0);
    setBatchCompleted(false);
    setIsUploading(true);
    setGlobalError(null);

    try {
      const authRes = await config.ensureAccessToken();
      if ('error' in authRes) {
        setGlobalError(authRes.error);
        return;
      }

      const result = await executeUploadPipeline({
        itemsToRun,
        userId: authRes.userId,
        accessToken: authRes.accessToken,
        config,
        abortController,
        cancelRequestedRef,
        setIsCheckingDuplicates,
        setConsecutiveFailureBurst,
        onFinalizingDelta: (delta) => setFinalizingCount((c) => Math.max(0, c + delta)),
        updateItem,
        updateItemsBatch,
      });

      if (result.earlyExit) {
        if (!cancelRequestedRef.current) setBatchCompleted(true);
        return;
      }

      if (cancelRequestedRef.current) {
        setQueue(markQueuedItemsCancelled);
      }

      if (result.anyUploaded && onUploadSuccess) onUploadSuccess();
      setBatchCompleted(true);
    } catch (err) {
      console.error('Bulk upload error:', err);
      setGlobalError(err instanceof Error ? err.message : 'Bulk upload failed unexpectedly.');
    } finally {
      flushPendingPatches();
      uploadAbortControllerRef.current = null;
      setFinalizingCount(0);
      setIsCancelling(false);
      setIsUploading(false);
    }
  };

  const handleStartUpload = () => {
    if (!user) {
      setGlobalError('Please ensure you are signed in before uploading.');
      return;
    }
    const runnable = queue.filter((item) => item.status === 'queued');
    if (runnable.length === 0) return;
    void runBatch(runnable);
  };

  const handleRetryFailed = () => {
    if (!user || isUploading) return;
    const retryableItems = queue.filter(
      (item) => item.status === 'failed' || item.status === 'cancelled'
    );
    if (retryableItems.length === 0) return;

    const resetItems = resetRetryableQueueItems(retryableItems);
    setQueue(resetRetryableQueueItems);
    void runBatch(resetItems);
  };

  const counts = useMemo(() => computeQueueCounts(queue), [queue]);

  useUploadFailureReporter({
    queue,
    clearEpoch: clearEpochRef.current,
    userId: user?.id ?? null,
    ensureAccessToken: config.ensureAccessToken,
  });

  useEffect(() => {
    if (!batchCompleted || isUploading || queue.length === 0) return;
    const remaining = counts.queued + counts.uploading;
    if (
      remaining !== 0 ||
      counts.failed > 0 ||
      counts.cancelled > 0 ||
      counts.skipped > 0 ||
      counts.rejected > 0
    ) {
      return;
    }

    cancelAutoReset();
    autoResetTimerRef.current = setTimeout(() => {
      setQueue((prev) =>
        prev.filter((item) => item.status === 'failed' || item.status === 'cancelled')
      );
      setQueueFilter('all');
      setShowAllItems(false);
      setBatchCompleted(false);
      autoResetTimerRef.current = null;
    }, 1500);

    return () => cancelAutoReset();
  }, [
    batchCompleted,
    isUploading,
    queue.length,
    counts.queued,
    counts.uploading,
    counts.failed,
    counts.cancelled,
    counts.skipped,
    counts.rejected,
    cancelAutoReset,
  ]);

  const filteredQueue = useMemo(() => filterQueueItems(queue, queueFilter), [queue, queueFilter]);
  const visibleQueue = showAllItems ? filteredQueue : filteredQueue.slice(0, 100);

  return {
    isAdmin,
    queue,
    isDragging,
    queueFilter,
    setQueueFilter,
    showAllItems,
    setShowAllItems,
    isUploading,
    isCancelling,
    isCheckingDuplicates,
    prepProgress,
    finalizingCount,
    consecutiveFailureBurst,
    globalError,
    setGlobalError,
    fileInputRef,
    counts,
    filteredQueue,
    visibleQueue,
    addFilesToQueue,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    handleStartUpload,
    handleRetryFailed,
    handleCancelUpload,
    clearCompleted,
    clearAllQueue,
    removeQueueItem,
  };
}
