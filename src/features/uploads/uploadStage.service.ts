import { BUCKET_NAME, supabase, supabaseUrl } from '../../lib/supabase';
import { fetchWithNetworkRetry } from '../../lib/networkRetry';
import {
  formatUploadFailureReason,
  isDatabaseOrGatewayTimeoutError,
  isTransientNetworkUploadError,
  normalizeZipMimeType,
} from '../../lib/uploadDedupe';
import { withUploadTimeout } from './uploadZone.model';
import type {
  FinalizeCandidate,
  QueueItem,
  StagedUploadCandidate,
} from './uploadZone.types';

/** Upload a single ZIP archive into a temporary staging path in Supabase Storage. */
export async function stageSingleQueueItem(params: {
  item: QueueItem;
  userId: string;
  stagingPrefix: string;
  memoryFile: File;
  resolvedSha256: string | null;
  resolvedContentSha256: string | null;
  v21BatchId: string | null;
  v21CaseIds: string[];
  v21CaseRawHashes: string[];
  cancelRequestedRef: { current: boolean };
  releaseFingerprints: () => void;
  recordFailureBurst: () => void;
  updateItem: (id: string, patch: Partial<QueueItem>) => void;
  onStaged: (candidate: StagedUploadCandidate) => void;
  onCleanupPath: (path: string) => void;
}): Promise<void> {
  const {
    item,
    userId,
    stagingPrefix,
    memoryFile,
    resolvedSha256,
    resolvedContentSha256,
    v21BatchId,
    v21CaseIds,
    v21CaseRawHashes,
    cancelRequestedRef,
    releaseFingerprints,
    recordFailureBurst,
    updateItem,
    onStaged,
    onCleanupPath,
  } = params;

  if (cancelRequestedRef.current) {
    updateItem(item.id, { status: 'cancelled', reason: 'Cancelled by user' });
    return;
  }

  updateItem(item.id, {
    status: 'uploading',
    reason: undefined,
    sha256: resolvedSha256,
    contentSha256: resolvedContentSha256,
  });

  try {
    const safeMimeType = normalizeZipMimeType(memoryFile.type);
    const batchId = crypto.randomUUID();
    let storagePath = `${userId}/${stagingPrefix}${batchId}.zip`;

    const attemptStorageUpload = async (targetPath: string) =>
      withUploadTimeout(
        supabase.storage.from(BUCKET_NAME).upload(targetPath, memoryFile, {
          cacheControl: '3600',
          upsert: false,
          contentType: safeMimeType,
        }),
        60000,
        'Storage upload timed out'
      );

    let { error: storageError } = await attemptStorageUpload(storagePath);

    if (
      !cancelRequestedRef.current &&
      storageError &&
      (storageError.message.toLowerCase().includes('already exists') ||
        (storageError as { statusCode?: string }).statusCode === '409')
    ) {
      storagePath = `${userId}/${stagingPrefix}${batchId}_${Date.now()}.zip`;
      const retryRes = await attemptStorageUpload(storagePath);
      storageError = retryRes.error;
    }

    if (
      !cancelRequestedRef.current &&
      storageError &&
      isTransientNetworkUploadError(storageError.message) &&
      !isDatabaseOrGatewayTimeoutError(storageError.message)
    ) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      const retryNetworkRes = await attemptStorageUpload(storagePath);
      storageError = retryNetworkRes.error;
    }

    if (storageError) {
      releaseFingerprints();
      if (cancelRequestedRef.current) {
        updateItem(item.id, { status: 'cancelled', reason: 'Cancelled by user' });
        return;
      }
      const rawMsg = storageError.message || 'Storage upload failed';
      let reason = formatUploadFailureReason(rawMsg);
      if (rawMsg.toLowerCase().includes('row-level security')) {
        const { data: latestSession } = await supabase.auth
          .getSession()
          .catch(() => ({ data: { session: null } }));
        reason = !latestSession?.session?.access_token
          ? `Session expired or missing auth token (${rawMsg}) — please sign out, sign in again, and click Retry Failed`
          : `Storage RLS rejected upload (${rawMsg})`;
      }
      recordFailureBurst();
      updateItem(item.id, { status: 'failed', reason });
      return;
    }

    if (cancelRequestedRef.current) {
      onCleanupPath(storagePath);
      releaseFingerprints();
      updateItem(item.id, { status: 'cancelled', reason: 'Cancelled by user' });
      return;
    }

    onStaged({
      item,
      batchId,
      storagePath,
      originalFilename: memoryFile.name,
      fileSizeBytes: memoryFile.size,
      mimeType: safeMimeType,
      sha256: resolvedSha256,
      contentSha256: resolvedContentSha256,
      v21BatchId,
      v21CaseIds,
      v21CaseRawHashes,
    });
  } catch (err) {
    releaseFingerprints();
    if (cancelRequestedRef.current) {
      updateItem(item.id, { status: 'cancelled', reason: 'Cancelled by user' });
      return;
    }
    const rawUnexpectedMsg =
      err instanceof Error ? err.message : 'Unexpected upload error';
    recordFailureBurst();
    updateItem(item.id, {
      status: 'failed',
      reason: formatUploadFailureReason(rawUnexpectedMsg),
    });
  }
}

/** Rename committed staging archives into canonical corpus_XXXXXX.zip storage paths via Edge. */
export async function finalizeSerialStorageBatch(params: {
  chunk: FinalizeCandidate[];
  accessToken: string;
  finalizeBatchAction: string;
  finalizeSingleAction: string;
  abortSignal: AbortSignal;
  onFinalizingDelta: (delta: number) => void;
  updateItem: (id: string, patch: Partial<QueueItem>) => void;
  updateItemsBatch: (patches: Map<string, Partial<QueueItem>>) => void;
}): Promise<void> {
  const {
    chunk,
    accessToken,
    finalizeBatchAction,
    finalizeSingleAction,
    abortSignal,
    onFinalizingDelta,
    updateItem,
    updateItemsBatch,
  } = params;
  if (chunk.length === 0 || !supabaseUrl || !accessToken) return;

  onFinalizingDelta(chunk.length);
  try {
    const res = await fetchWithNetworkRetry(
      `${supabaseUrl}/functions/v1/corpus-upload?action=${finalizeBatchAction}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          items: chunk.map((c) => ({ upload_id: c.uploadId, batch_id: c.batchId })),
        }),
      },
      { retries: 2, retryDelaysMs: [250, 750], timeoutMs: 25000 }
    );
    if (res.ok) {
      const payload = (await res.json()) as {
        results?: { upload_id: string; ok: boolean; storage_path?: string }[];
      };
      if (Array.isArray(payload.results)) {
        const byUploadId = new Map(chunk.map((c) => [c.uploadId, c.itemId]));
        const patches = new Map<string, Partial<QueueItem>>();
        for (const r of payload.results) {
          const itemId = byUploadId.get(r.upload_id);
          if (itemId && r.ok && typeof r.storage_path === 'string') {
            patches.set(itemId, { storagePath: r.storage_path });
          }
        }
        updateItemsBatch(patches);
        return;
      }
    }

    if (res.status === 400 || res.status === 404) {
      await Promise.all(
        chunk.map(async (c) => {
          try {
            const singleRes = await fetchWithNetworkRetry(
              `${supabaseUrl}/functions/v1/corpus-upload?action=${finalizeSingleAction}`,
              {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  upload_id: c.uploadId,
                  batch_id: c.batchId,
                  ...(c.sha256 ? { sha256: c.sha256 } : {}),
                  ...(c.contentSha256 ? { content_sha256: c.contentSha256 } : {}),
                }),
              },
              { retries: 1, retryDelaysMs: [300], timeoutMs: 12000 }
            );
            if (singleRes.ok) {
              const p = (await singleRes.json()) as {
                ok?: boolean;
                storage_path?: string;
              };
              if (p.ok && typeof p.storage_path === 'string') {
                updateItem(c.itemId, { storagePath: p.storage_path });
              }
            }
          } catch {
            // Non-fatal: canonical path can be aligned asynchronously
          }
        })
      );
    }
  } catch (err) {
    if (!abortSignal.aborted) {
      console.warn('Could not finalize serial storage batch immediately:', err);
    }
  } finally {
    onFinalizingDelta(-chunk.length);
  }
}
