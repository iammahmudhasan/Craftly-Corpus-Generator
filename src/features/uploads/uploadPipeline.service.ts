import { createConcurrencyLimiter } from '../../lib/uploadDedupe';
import { preflightQueueCandidates } from './uploadZone.model';
import { checkServerDuplicatesForItems } from './uploadDuplicate.service';
import {
  cleanupStagedStorageObjects,
  commitStagedBatchToDb,
} from './uploadCommit.service';
import {
  finalizeSerialStorageBatch,
  stageSingleQueueItem,
} from './uploadStage.service';
import type {
  FinalizeCandidate,
  QueueItem,
  StagedUploadCandidate,
  UploadQueueConfig,
} from './uploadZone.types';

/** Execute the 3-stage upload pipeline (parallel storage staging -> batched DB commits -> Edge finalization). */
export async function executeUploadPipeline(params: {
  itemsToRun: QueueItem[];
  userId: string;
  accessToken: string;
  config: UploadQueueConfig;
  abortController: AbortController;
  cancelRequestedRef: { current: boolean };
  setIsCheckingDuplicates: (val: boolean) => void;
  setConsecutiveFailureBurst: (val: number) => void;
  onFinalizingDelta: (delta: number) => void;
  updateItem: (id: string, patch: Partial<QueueItem>) => void;
  updateItemsBatch: (patches: Map<string, Partial<QueueItem>>) => void;
}): Promise<{ anyUploaded: boolean; earlyExit?: boolean }> {
  const {
    itemsToRun,
    userId,
    accessToken,
    config,
    abortController,
    cancelRequestedRef,
    setIsCheckingDuplicates,
    setConsecutiveFailureBurst,
    onFinalizingDelta,
    updateItem,
    updateItemsBatch,
  } = params;

  const {
    resolvedHashes,
    resolvedContentHashes,
    resolvedCaseRawHashes,
    resolvedV21BatchIds,
    resolvedV21CaseIds,
    resolvedDefects,
    resolvedSummaries,
    memoryFiles,
  } = await config.prepareSnapshots(itemsToRun, config.maxFileSizeBytes);

  if (cancelRequestedRef.current) {
    return { anyUploaded: false, earlyExit: true };
  }

  const validCandidates = itemsToRun
    .filter((it) => !resolvedDefects.has(it.id) && !it.serverDeduped)
    .map((it) => ({
      ...it,
      sha256: resolvedHashes.get(it.id) ?? it.sha256 ?? null,
      contentSha256: resolvedContentHashes.get(it.id) ?? it.contentSha256 ?? null,
      v21CaseRawHashes: resolvedCaseRawHashes.get(it.id) ?? it.v21CaseRawHashes ?? [],
      v21BatchId: resolvedV21BatchIds.get(it.id) ?? it.v21BatchId ?? null,
      v21CaseIds: resolvedV21CaseIds.get(it.id) ?? it.v21CaseIds ?? [],
    }));
  if (validCandidates.length > 0) setIsCheckingDuplicates(true);
  const { dupMap: serverDuplicateReasons } =
    validCandidates.length > 0
      ? await checkServerDuplicatesForItems({
          userPresent: true,
          items: validCandidates,
          chunkSize: config.duplicateCheckChunkSize,
          duplicateCheckRpcName: config.duplicateCheckRpcName,
          contentHashField: config.contentHashField,
        }).finally(() => setIsCheckingDuplicates(false))
      : { dupMap: new Map<string, string>() };

  const {
    preflightPatches,
    uploadableItems,
    existingHashes,
    existingContentHashes,
    existingCaseRawHashes,
  } = preflightQueueCandidates({
    itemsToRun,
    minFileSizeBytes: config.minFileSizeBytes,
    maxFileSizeBytes: config.maxFileSizeBytes,
    resolvedHashes,
    resolvedContentHashes,
    resolvedCaseRawHashes,
    resolvedDefects,
    resolvedSummaries,
    serverDuplicateReasons,
  });
  updateItemsBatch(preflightPatches);

  if (uploadableItems.length === 0 || cancelRequestedRef.current) {
    return { anyUploaded: false, earlyExit: true };
  }

  const runFinalize = createConcurrencyLimiter(Math.min(3, config.finalizeConcurrency));
  let anyUploaded = false;
  let consecutiveFailures = 0;

  const recordFailureBurst = (countDelta = 1) => {
    consecutiveFailures += countDelta;
    if (consecutiveFailures >= config.consecutiveFailureWarningThreshold) {
      setConsecutiveFailureBurst(consecutiveFailures);
    }
  };

  const resetFailureBurst = () => {
    if (consecutiveFailures > 0) {
      consecutiveFailures = 0;
      setConsecutiveFailureBurst(0);
    }
  };

  const stagedForDb: StagedUploadCandidate[] = [];
  const finalizeBuffer: FinalizeCandidate[] = [];
  const storageCleanupBuffer: string[] = [];
  let storageDone = false;
  let dbDone = false;

  const releaseFingerprints = (
    sha256: string | null,
    contentSha256: string | null,
    caseRawHashes: string[]
  ) => {
    if (sha256) existingHashes.delete(sha256);
    if (contentSha256) existingContentHashes.delete(contentSha256);
    for (const h of caseRawHashes) existingCaseRawHashes.delete(h);
  };

  const releaseFingerprintsFor = (cand: StagedUploadCandidate) =>
    releaseFingerprints(cand.sha256, cand.contentSha256, cand.v21CaseRawHashes);

  let cursor = 0;
  const workerCount = Math.min(config.storageUploadConcurrency, uploadableItems.length);
  const storageWorkersPromise = Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < uploadableItems.length) {
        if (cancelRequestedRef.current) break;
        const nextItem = uploadableItems[cursor++];
        if (!nextItem) continue;
        const sha = resolvedHashes.get(nextItem.id) ?? nextItem.sha256 ?? null;
        const cSha = resolvedContentHashes.get(nextItem.id) ?? nextItem.contentSha256 ?? null;
        const cRaw = resolvedCaseRawHashes.get(nextItem.id) ?? nextItem.v21CaseRawHashes ?? [];
        await stageSingleQueueItem({
          item: nextItem,
          userId,
          stagingPrefix: config.stagingPrefix,
          memoryFile: memoryFiles.get(nextItem.id) ?? nextItem.file,
          resolvedSha256: sha,
          resolvedContentSha256: cSha,
          v21BatchId: resolvedV21BatchIds.get(nextItem.id) ?? nextItem.v21BatchId ?? null,
          v21CaseIds: resolvedV21CaseIds.get(nextItem.id) ?? nextItem.v21CaseIds ?? [],
          v21CaseRawHashes: cRaw,
          cancelRequestedRef,
          releaseFingerprints: () => releaseFingerprints(sha, cSha, cRaw),
          recordFailureBurst: () => recordFailureBurst(1),
          updateItem,
          onStaged: (cand) => stagedForDb.push(cand),
          onCleanupPath: (p) => storageCleanupBuffer.push(p),
        });
      }
    })
  ).finally(() => {
    storageDone = true;
  });

  const dbLoopPromise = (async () => {
    while (!storageDone || stagedForDb.length > 0) {
      // Commit what is there: files that arrive during a commit form the next batch.
      if (stagedForDb.length > 0) {
        const batch = stagedForDb.splice(0, config.dbCommitBatchSize);
        if (cancelRequestedRef.current) {
          const patches = new Map<string, Partial<QueueItem>>();
          for (const cand of batch) {
            storageCleanupBuffer.push(cand.storagePath);
            releaseFingerprintsFor(cand);
            patches.set(cand.item.id, { status: 'cancelled', reason: 'Cancelled by user' });
          }
          updateItemsBatch(patches);
        } else {
          await commitStagedBatchToDb(batch, {
            userId,
            targetDataset: config.defaultDatasetName,
            targetVersion: config.defaultModelVersion,
            submitRpcName: config.submitRpcName,
            cancelRequestedRef,
            runDbInsert: config.dbInsertLimiter,
            releaseFingerprintsFor,
            recordFailureBurst,
            resetFailureBurst,
            markAnyUploaded: () => {
              anyUploaded = true;
            },
            updateItemsBatch,
            enqueueFinalize: (items) => finalizeBuffer.push(...items),
            enqueueCleanup: (paths) => storageCleanupBuffer.push(...paths),
          });
        }
      } else {
        await new Promise((r) => setTimeout(r, 15));
      }
    }
  })().finally(() => {
    dbDone = true;
  });

  const finalizePromises: Promise<void>[] = [];
  const finalizeLoopPromise = (async () => {
    while (!dbDone || finalizeBuffer.length > 0) {
      if (
        finalizeBuffer.length >= config.finalizeBatchSize ||
        (dbDone && finalizeBuffer.length > 0)
      ) {
        const batch = finalizeBuffer.splice(0, config.finalizeBatchSize);
        finalizePromises.push(
          runFinalize(() =>
            finalizeSerialStorageBatch({
              chunk: batch,
              accessToken,
              finalizeBatchAction: config.finalizeBatchAction,
              finalizeSingleAction: config.finalizeSingleAction,
              abortSignal: abortController.signal,
              onFinalizingDelta,
              updateItem,
              updateItemsBatch,
            })
          )
        );
      } else {
        await new Promise((r) => setTimeout(r, 60));
      }
    }
    await Promise.all(finalizePromises);
  })();

  await Promise.all([storageWorkersPromise, dbLoopPromise]);

  // The files are stored and numbered now. Their final names and the removal of refused copies
  // follow in the background; the server does both itself if this tab closes first.
  void finalizeLoopPromise
    .then(() => cleanupStagedStorageObjects(storageCleanupBuffer.splice(0)))
    .catch((err) => console.warn('Upload housekeeping is left to the server:', err));

  return { anyUploaded };
}
