import React, { useState, useRef, useCallback, useMemo, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase, supabaseUrl, BUCKET_NAME, formatBytes } from '../lib/supabase';
import { fetchWithNetworkRetry } from '../lib/networkRetry';
import {
  chunkArray,
  classifyIncomingFilesByHash,
  classifyUniqueViolationError,
  createConcurrencyLimiter,
  formatUploadFailureReason,
  isDatabaseOrGatewayTimeoutError,
  isTransientNetworkUploadError,
  isValidZipFileMeta,
  MAX_UPLOAD_ZIP_BYTES,
  normalizeZipMimeType,
  snapshotZipFileToMemory,
  type IncomingHashCandidate,
} from '../lib/uploadDedupe';
import {
  UploadCloud,
  FileArchive,
  CheckCircle2,
  X,
  ArrowRight,
  AlertCircle,
  Loader2,
  RotateCcw,
  Trash2,
  Plus,
} from 'lucide-react';

const MAX_FILE_SIZE_BYTES = MAX_UPLOAD_ZIP_BYTES; // 170 KB
// Keep Postgres serial insert concurrency modest (2) so batch submissions do not saturate PgBouncer or serial locks,
// while running Storage uploads (8x) and serial finalization (6x) in parallel pipeline stages.
const CONCURRENCY_LIMIT = 2;
const STORAGE_UPLOAD_CONCURRENCY = 8;
const FINALIZE_CONCURRENCY = 6;
const DEFAULT_DATASET_NAME = 'default-corpus';
const DEFAULT_MODEL_VERSION = 'v1.0';

function formatSerialArchiveFilename(seq: number | null | undefined): string | null {
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq <= 0) return null;
  return `corpus_${String(seq).padStart(6, '0')}.zip`;
}

function withTimeout<T>(promise: PromiseLike<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    Promise.resolve(promise),
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error(label)), ms);
    }),
  ]);
}

type BulkItemStatus =
  | 'queued'
  | 'uploading'
  | 'uploaded'
  | 'skipped_duplicate'
  | 'rejected_size'
  | 'failed';

interface QueueItem {
  id: string;
  file: File;
  status: BulkItemStatus;
  reason?: string;
  sha256?: string | null;
  corpusSeq?: number | null;
  batchId?: string;
  storagePath?: string;
}

interface UploadZoneProps {
  onUploadSuccess?: () => void;
}

export const UploadZone: React.FC<UploadZoneProps> = ({ onUploadSuccess }) => {
  const { user, profile, isProfileLoading } = useAuth();
  const isAdmin =
    !(isProfileLoading && !profile) &&
    String(profile?.role || '').trim().toLowerCase() === 'admin';

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [queueFilter, setQueueFilter] = useState<'all' | 'uploaded' | 'skipped' | 'failed'>('all');
  const [showAllItems, setShowAllItems] = useState(false);

  // Upload states
  const [isUploading, setIsUploading] = useState(false);
  const [finalizingCount, setFinalizingCount] = useState(0);
  const [batchCompleted, setBatchCompleted] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const autoResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelAutoReset = useCallback(() => {
    if (autoResetTimerRef.current) {
      clearTimeout(autoResetTimerRef.current);
      autoResetTimerRef.current = null;
    }
  }, []);

  const addFilesToQueue = useCallback(async (fileList: FileList | File[]) => {
    cancelAutoReset();
    setBatchCompleted(false);
    setGlobalError(null);
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const candidates: IncomingHashCandidate<File>[] = await Promise.all(
      incoming.map(async (file) => {
        const id = crypto.randomUUID();
        let snappedFile = file;
        let sha256: string | null = null;
        let readError: string | null = null;
        if (isValidZipFileMeta(file.name, file.type) && file.size <= MAX_FILE_SIZE_BYTES) {
          const snap = await snapshotZipFileToMemory(file);
          snappedFile = snap.file;
          sha256 = snap.sha256;
          readError = snap.readError;
        }
        return {
          id,
          file: snappedFile,
          name: file.name,
          size: file.size,
          type: file.type,
          sha256,
          readError,
        };
      })
    );

    setQueue((prev) => {
      const existingActiveHashes = prev
        .filter(
          (item) =>
            (item.status === 'queued' ||
              item.status === 'uploading' ||
              item.status === 'uploaded') &&
            typeof item.sha256 === 'string' &&
            item.sha256.length === 64
        )
        .map((item) => item.sha256 as string);

      const additions = classifyIncomingFilesByHash(candidates, existingActiveHashes, MAX_FILE_SIZE_BYTES);
      return [...prev, ...additions];
    });
  }, [cancelAutoReset]);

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
        addFilesToQueue(e.dataTransfer.files);
      }
    },
    [addFilesToQueue]
  );

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length > 0) {
      await addFilesToQueue(files);
    }
    inputEl.value = '';
  };

  const updateItem = (id: string, patch: Partial<QueueItem>) => {
    setQueue((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const removeQueueItem = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const clearCompleted = () => {
    cancelAutoReset();
    setBatchCompleted(false);
    setQueue((prev) =>
      prev.filter((item) => item.status === 'queued' || item.status === 'uploading' || item.status === 'failed')
    );
    setShowAllItems(false);
  };

  const clearAllQueue = () => {
    if (isUploading) return;
    cancelAutoReset();
    setBatchCompleted(false);
    setQueue([]);
    setGlobalError(null);
    setQueueFilter('all');
    setShowAllItems(false);
  };

  // Run controlled concurrency pool to prevent DB lock & PgBouncer saturation
  const runBatch = async (itemsToRun: QueueItem[]) => {
    if (!user || itemsToRun.length === 0) return;

    cancelAutoReset();
    setBatchCompleted(false);
    setIsUploading(true);
    setGlobalError(null);

    try {
      let { data: sessionCheck, error: sessionCheckErr } = await supabase.auth.getSession();
      if (sessionCheckErr || !sessionCheck?.session?.access_token) {
        const refreshed = await supabase.auth.refreshSession().catch(() => null);
        if (refreshed?.data?.session?.access_token) {
          sessionCheck = { session: refreshed.data.session };
          sessionCheckErr = null;
        }
      }
      if (sessionCheckErr || !sessionCheck?.session?.access_token) {
        setGlobalError(
          'Your login session expired or could not be refreshed. Please sign out and sign back in (if your device clock is ahead/behind, enable automatic time), then retry.'
        );
        return;
      }

      const userId = sessionCheck.session.user?.id || user.id;
      const accessToken = sessionCheck.session.access_token;

      // Ensure all queued files are memory-backed and have resolved SHA-256 hashes
      const resolvedHashes = new Map<string, string>();
      const memoryFiles = new Map<string, File>();
      await Promise.all(
        itemsToRun.map(async (item) => {
          if (item.file.size > MAX_FILE_SIZE_BYTES) return;
          if (item.sha256) {
            resolvedHashes.set(item.id, item.sha256);
            memoryFiles.set(item.id, item.file);
            return;
          }
          const snap = await snapshotZipFileToMemory(item.file);
          memoryFiles.set(item.id, snap.file);
          if (snap.sha256) {
            resolvedHashes.set(item.id, snap.sha256);
          }
        })
      );

      // Parallel pre-flight SHA-256 check in 200-hash chunks
      const existingHashes = new Set<string>();
      const uniqueBatchHashes = Array.from(new Set(resolvedHashes.values()));
      if (uniqueBatchHashes.length > 0) {
        try {
          await Promise.all(
            chunkArray(uniqueBatchHashes, 200).map(async (hashChunk) => {
              const { data: existingRows, error: preflightError } = await withTimeout(
                supabase
                  .from('corpus_uploads')
                  .select('sha256')
                  .in('sha256', hashChunk)
                  .eq('is_trashed', false)
                  .neq('status', 'failed'),
                5000,
                'Preflight duplicate check timed out'
              );

              if (!preflightError && existingRows) {
                for (const row of existingRows as { sha256: string | null }[]) {
                  if (row.sha256) {
                    existingHashes.add(row.sha256);
                  }
                }
              }
            })
          );
        } catch (preflightErr) {
          console.warn('Preflight duplicate check skipped:', preflightErr);
        }
      }

      const targetDataset = DEFAULT_DATASET_NAME;
      const targetVersion = DEFAULT_MODEL_VERSION;
      const runDbInsert = createConcurrencyLimiter(CONCURRENCY_LIMIT);
      const runFinalize = createConcurrencyLimiter(FINALIZE_CONCURRENCY);
      const finalizeTasks: Promise<void>[] = [];
      let anyUploaded = false;

      const processSingleItem = async (item: QueueItem) => {
        // Guard 1: Max 170 KB
        if (item.file.size > MAX_FILE_SIZE_BYTES) {
          updateItem(item.id, {
            status: 'rejected_size',
            reason: 'Exceeds 170 KB limit',
          });
          return;
        }

        // Guard 2: Content-hash (SHA-256) pre-flight & intra-batch duplicate check
        const fileSha256 = resolvedHashes.get(item.id) ?? item.sha256 ?? null;
        if (fileSha256) {
          if (existingHashes.has(fileSha256)) {
            updateItem(item.id, {
              status: 'skipped_duplicate',
              reason: 'Duplicate file content (SHA-256)',
              sha256: fileSha256,
            });
            return;
          }
          existingHashes.add(fileSha256);
        }

        updateItem(item.id, { status: 'uploading', reason: undefined, sha256: fileSha256 });

        let uploadedStoragePath: string | null = null;
        let pendingBatchId: string | null = null;
        let dbCommitted = false;

        try {
          const uploadFile = memoryFiles.get(item.id) ?? item.file;
          const safeMimeType = normalizeZipMimeType(uploadFile.type);
          const batchId = crypto.randomUUID();
          pendingBatchId = batchId;
          // Stage under a unique per-batch key in the user's folder, then immediately
          // finalize to the DB-assigned canonical serial filename (`corpus_XXXXXX.zip`).
          let storagePath = `${userId}/.staging_${batchId}.zip`;

          const attemptStorageUpload = async (targetPath: string) => {
            return await withTimeout(
              supabase.storage
                .from(BUCKET_NAME)
                .upload(targetPath, uploadFile, {
                  cacheControl: '3600',
                  upsert: false,
                  contentType: safeMimeType,
                }),
              30000,
              'Storage upload timed out'
            );
          };

          let { error: storageError } = await attemptStorageUpload(storagePath);

          // Retry with unique suffix on unlikely staging collision
          if (
            storageError &&
            (storageError.message.toLowerCase().includes('already exists') ||
              (storageError as { statusCode?: string }).statusCode === '409')
          ) {
            storagePath = `${userId}/.staging_${batchId}_${Date.now()}.zip`;
            const retryRes = await attemptStorageUpload(storagePath);
            storageError = retryRes.error;
          }

          // Retry once on genuine client/network fetch glitches, NOT on server DB/gateway 522/544 timeouts
          if (
            storageError &&
            isTransientNetworkUploadError(storageError.message) &&
            !isDatabaseOrGatewayTimeoutError(storageError.message)
          ) {
            await new Promise((resolve) => setTimeout(resolve, 400));
            const retryNetworkRes = await attemptStorageUpload(storagePath);
            storageError = retryNetworkRes.error;
          }

          if (storageError) {
            if (fileSha256) existingHashes.delete(fileSha256);
            const rawMsg = storageError.message || 'Storage upload failed';
            let reason = formatUploadFailureReason(rawMsg);
            if (rawMsg.toLowerCase().includes('row-level security')) {
              const { data: latestSession } = await supabase.auth.getSession().catch(() => ({
                data: { session: null },
              }));
              reason = !latestSession?.session?.access_token
                ? `Session expired or missing auth token (${rawMsg}) — please sign out, sign in again, and click Retry Failed`
                : `Storage RLS rejected upload (${rawMsg})`;
            }
            updateItem(item.id, {
              status: 'failed',
              reason,
            });
            return;
          }

          uploadedStoragePath = storagePath;

          const uploadRecord = {
            batch_id: batchId,
            uploaded_by: userId,
            original_filename: uploadFile.name,
            storage_path: storagePath,
            file_size_bytes: uploadFile.size,
            sha256: fileSha256,
            mime_type: safeMimeType,
            dataset_name: targetDataset,
            model_version: targetVersion,
            status: 'queued' as const,
          };

          let { data: insertedRow, error: dbError } = await runDbInsert(async () =>
            withTimeout(
              supabase
                .from('corpus_uploads')
                .insert([uploadRecord])
                .select('id, corpus_seq')
                .single(),
              20000,
              'Database insert timed out'
            )
          );

          if (
            dbError &&
            (dbError.code === 'PGRST204' || dbError.message.toLowerCase().includes('sha256'))
          ) {
            const { sha256: _ignored, ...legacyRecord } = uploadRecord;
            ({ data: insertedRow, error: dbError } = await runDbInsert(async () =>
              withTimeout(
                supabase
                  .from('corpus_uploads')
                  .insert([legacyRecord])
                  .select('id, corpus_seq')
                  .single(),
                20000,
                'Database insert retry timed out'
              )
            ));
          }

          if (dbError) {
            const isSerialConflict = dbError.message.toLowerCase().includes('corpus_seq');
            const isUniqueViolation =
              !isSerialConflict &&
              (dbError.code === '23505' ||
                dbError.message.includes('23505') ||
                dbError.message.toLowerCase().includes('duplicate key'));

            if (isUniqueViolation) {
              await supabase.storage.from(BUCKET_NAME).remove([storagePath]).catch(() => {});
              uploadedStoragePath = null;
              const classified = classifyUniqueViolationError(dbError.message || '');
              if (classified.status === 'failed' && fileSha256) {
                existingHashes.delete(fileSha256);
              }
              updateItem(item.id, classified);
              return;
            }

            if (fileSha256) existingHashes.delete(fileSha256);
            await supabase.storage.from(BUCKET_NAME).remove([storagePath]).catch(() => {});
            uploadedStoragePath = null;
            const rawDbMsg = dbError.message || 'Database insert failed';
            const reason = rawDbMsg.toLowerCase().includes('row-level security')
              ? `Database RLS rejected insert (${rawDbMsg})`
              : formatUploadFailureReason(rawDbMsg);
            updateItem(item.id, {
              status: 'failed',
              reason,
            });
            return;
          }

          dbCommitted = true;
          anyUploaded = true;
          const insertedId =
            typeof (insertedRow as { id?: unknown })?.id === 'string'
              ? (insertedRow as { id: string }).id
              : null;
          const corpusSeq =
            typeof (insertedRow as { corpus_seq?: unknown })?.corpus_seq === 'number'
              ? (insertedRow as { corpus_seq: number }).corpus_seq
              : null;

          // Mark uploaded immediately after DB serial commit while serial storage finalization runs in parallel
          updateItem(item.id, {
            status: 'uploaded',
            reason: undefined,
            sha256: fileSha256,
            corpusSeq,
            batchId,
            storagePath,
          });

          if (insertedId && supabaseUrl && accessToken) {
            setFinalizingCount((c) => c + 1);
            finalizeTasks.push(
              runFinalize(async () => {
                try {
                  const finalizeRes = await fetchWithNetworkRetry(
                    `${supabaseUrl}/functions/v1/corpus-upload?action=finalize_serial_storage`,
                    {
                      method: 'POST',
                      headers: {
                        Authorization: `Bearer ${accessToken}`,
                        'Content-Type': 'application/json',
                      },
                      body: JSON.stringify({
                        upload_id: insertedId,
                        batch_id: batchId,
                        ...(fileSha256 ? { sha256: fileSha256 } : {}),
                      }),
                    },
                    { retries: 2, retryDelaysMs: [200, 650], timeoutMs: 12000 }
                  );
                  if (finalizeRes.ok) {
                    const finalizePayload = (await finalizeRes.json()) as {
                      ok?: boolean;
                      storage_path?: string;
                    };
                    if (finalizePayload.ok && typeof finalizePayload.storage_path === 'string') {
                      updateItem(item.id, { storagePath: finalizePayload.storage_path });
                    }
                  }
                } catch (finalizeErr) {
                  console.warn('Could not finalize serial storage path immediately:', finalizeErr);
                } finally {
                  setFinalizingCount((c) => Math.max(0, c - 1));
                }
              })
            );
          }
        } catch (err) {
          if (uploadedStoragePath && !dbCommitted) {
            let committedRow: { corpus_seq?: number | null } | null = null;
            if (pendingBatchId) {
              try {
                const { data: existingRow } = await withTimeout(
                  supabase
                    .from('corpus_uploads')
                    .select('corpus_seq')
                    .eq('batch_id', pendingBatchId)
                    .maybeSingle(),
                  5000,
                  'DB verification timed out'
                );
                if (existingRow) {
                  committedRow = existingRow as { corpus_seq?: number | null };
                }
              } catch {
                // Ignore verification failure and proceed with safe cleanup
              }
            }

            if (committedRow) {
              anyUploaded = true;
              updateItem(item.id, {
                status: 'uploaded',
                reason: undefined,
                sha256: fileSha256,
                corpusSeq: typeof committedRow.corpus_seq === 'number' ? committedRow.corpus_seq : null,
                batchId: pendingBatchId ?? undefined,
                storagePath: uploadedStoragePath,
              });
              return;
            }

            await supabase.storage.from(BUCKET_NAME).remove([uploadedStoragePath]).catch(() => {});
          }

          if (fileSha256) existingHashes.delete(fileSha256);
          const rawUnexpectedMsg =
            err instanceof Error ? err.message : 'Unexpected upload error';
          updateItem(item.id, {
            status: 'failed',
            reason: formatUploadFailureReason(rawUnexpectedMsg),
          });
        }
      };

      let cursor = 0;
      const workerCount = Math.min(STORAGE_UPLOAD_CONCURRENCY, itemsToRun.length);
      const workers = Array.from({ length: workerCount }, async () => {
        while (cursor < itemsToRun.length) {
          const nextItem = itemsToRun[cursor++];
          if (nextItem) {
            await processSingleItem(nextItem);
          }
        }
      });

      await Promise.all(workers);
      await Promise.all(finalizeTasks);

      if (anyUploaded && onUploadSuccess) {
        onUploadSuccess();
      }
      setBatchCompleted(true);
    } catch (err) {
      console.error('Bulk upload error:', err);
      setGlobalError(err instanceof Error ? err.message : 'Bulk upload failed unexpectedly.');
    } finally {
      setFinalizingCount(0);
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
    runBatch(runnable);
  };

  const handleRetryFailed = () => {
    if (!user || isUploading) return;
    const failedItems = queue.filter((item) => item.status === 'failed');
    if (failedItems.length === 0) return;

    const resetItems = failedItems.map((item) => ({
      ...item,
      status: 'queued' as const,
      reason: undefined,
    }));

    setQueue((prev) =>
      prev.map((item) =>
        item.status === 'failed' ? { ...item, status: 'queued', reason: undefined } : item
      )
    );

    runBatch(resetItems);
  };

  // Summary counts
  const counts = useMemo(() => {
    let queued = 0;
    let uploading = 0;
    let uploaded = 0;
    let skipped = 0;
    let rejected = 0;
    let failed = 0;

    for (const item of queue) {
      if (item.status === 'queued') queued++;
      else if (item.status === 'uploading') uploading++;
      else if (item.status === 'uploaded') uploaded++;
      else if (item.status === 'skipped_duplicate') skipped++;
      else if (item.status === 'rejected_size') rejected++;
      else if (item.status === 'failed') failed++;
    }

    const total = queue.length;
    const processed = uploaded + skipped + rejected + failed;
    const percent = total > 0 ? Math.round((processed / total) * 100) : 0;

    return { total, queued, uploading, uploaded, skipped, rejected, failed, processed, percent };
  }, [queue]);

  // Auto-reset temporary batch queue UI 1500ms after batch finishes processing
  useEffect(() => {
    if (!batchCompleted || isUploading || queue.length === 0) {
      return;
    }

    const remaining = counts.queued + counts.uploading;
    if (remaining !== 0) {
      return;
    }

    cancelAutoReset();
    autoResetTimerRef.current = setTimeout(() => {
      setQueue((prev) => prev.filter((item) => item.status === 'failed'));
      setQueueFilter('all');
      setShowAllItems(false);
      setBatchCompleted(false);
      autoResetTimerRef.current = null;
    }, 1500);

    return () => {
      cancelAutoReset();
    };
  }, [
    batchCompleted,
    isUploading,
    queue.length,
    counts.queued,
    counts.uploading,
    cancelAutoReset,
  ]);

  const filteredQueue = useMemo(() => {
    if (queueFilter === 'all') return queue;
    if (queueFilter === 'uploaded') return queue.filter((i) => i.status === 'uploaded');
    if (queueFilter === 'skipped')
      return queue.filter(
        (i) => i.status === 'skipped_duplicate' || i.status === 'rejected_size'
      );
    return queue.filter((i) => i.status === 'failed');
  }, [queue, queueFilter]);

  const visibleQueue = showAllItems ? filteredQueue : filteredQueue.slice(0, 100);

  const renderStatusPill = (item: QueueItem) => {
    switch (item.status) {
      case 'queued':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-medium bg-zinc-50 text-zinc-600 border border-zinc-200/90 whitespace-nowrap shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-400" />
            <span>Queued</span>
          </span>
        );
      case 'uploading':
        return (
          <span className="relative overflow-hidden upload-shimmer-light inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-semibold bg-white text-black border border-zinc-400/90 shadow-[0_1px_2px_rgba(0,0,0,0.06)] whitespace-nowrap shrink-0">
            <Loader2 className="w-3 h-3 animate-spin text-black shrink-0" />
            <span>Uploading</span>
          </span>
        );
      case 'uploaded':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-semibold bg-[#09090B] text-white border border-black shadow-[0_1px_2px_rgba(0,0,0,0.08)] whitespace-nowrap shrink-0 animate-[uploadBadgePop_220ms_ease-out]">
            <CheckCircle2 className="w-3 h-3 text-white shrink-0" />
            <span>Uploaded</span>
            {isAdmin && item.corpusSeq != null && (
              <span className="font-mono text-[10px] font-semibold text-zinc-300 border-l border-zinc-700 pl-1.5">
                #{item.corpusSeq}
              </span>
            )}
          </span>
        );
      case 'skipped_duplicate':
        return (
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-medium bg-white text-zinc-700 border border-zinc-300 whitespace-nowrap shrink-0">
            Skipped (Duplicate)
          </span>
        );
      case 'rejected_size':
        return (
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-medium bg-white text-zinc-700 border border-zinc-300 whitespace-nowrap shrink-0">
            Rejected (&gt;170 KB)
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-zinc-100 text-black border border-zinc-400 whitespace-nowrap shrink-0">
            <AlertCircle className="w-3 h-3 text-black shrink-0" />
            <span>Failed</span>
          </span>
        );
    }
  };

  return (
    <div className="w-full bg-white border border-zinc-200/90 rounded-2xl p-5 sm:p-7 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
      {/* Header */}
      <div className="mb-5 pb-4 border-b border-zinc-200/80">
        <h2 className="text-lg font-bold tracking-tight text-black flex flex-wrap items-center gap-2.5">
          <span>Frictionless Corpus Ingestion</span>
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] leading-none font-mono font-semibold bg-zinc-100 text-zinc-700 border border-zinc-200/90 uppercase tracking-wider shrink-0 whitespace-nowrap">
            .ZIP ONLY • MAX 170 KB • BULK READY
          </span>
        </h2>
        <p className="text-xs text-zinc-600 mt-1.5 font-sans">
          Drop one or hundreds of <code className="text-black font-mono bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded">.zip</code> corpus archives at once. Processed rapidly across {STORAGE_UPLOAD_CONCURRENCY} parallel upload streams.
        </p>
      </div>

      {/* Global Error Banner */}
      {globalError && (
        <div className="mb-5 p-4 rounded-xl bg-zinc-100 border border-zinc-300 text-black text-xs flex items-start space-x-3">
          <AlertCircle className="w-4 h-4 shrink-0 text-black mt-0.5" />
          <div className="flex-1">
            <strong className="block font-semibold text-black mb-0.5">Upload Error</strong>
            <p className="leading-relaxed text-zinc-700">{globalError}</p>
          </div>
          <button onClick={() => setGlobalError(null)} className="text-zinc-500 hover:text-black">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Drag & Drop Upload Zone (Always supports dropping/adding more files) */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => !isUploading && fileInputRef.current?.click()}
        className={`group relative border-2 border-dashed rounded-xl text-center transition-all duration-150 ${
          queue.length > 0 ? 'px-5 py-6' : 'px-6 py-12 sm:py-14'
        } ${
          isDragging
            ? 'border-black bg-zinc-100/90 ring-2 ring-black/10 scale-[0.998]'
            : isUploading
            ? 'border-zinc-200 bg-zinc-50/70 cursor-not-allowed opacity-75'
            : 'border-zinc-300 bg-[#FAFAFA] hover:border-zinc-900 hover:bg-zinc-50 cursor-pointer'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".zip,application/zip,application/x-zip-compressed"
          multiple
          onChange={handleFileInputChange}
          className="hidden"
        />

        <div className="flex flex-col items-center justify-center gap-3.5">
          <div
            className={`p-3.5 rounded-2xl transition-all duration-150 ${
              isDragging
                ? 'bg-black text-white shadow-sm ring-4 ring-black/10'
                : 'bg-white text-black border border-zinc-200 shadow-xs group-hover:border-zinc-400 group-hover:shadow-sm'
            }`}
          >
            <UploadCloud className={queue.length > 0 ? 'w-6 h-6' : 'w-7 h-7'} />
          </div>

          <div className="space-y-1">
            <p className="text-sm font-semibold text-zinc-950 tracking-tight">
              {queue.length > 0 ? (
                <>
                  Drop more <span className="font-mono bg-zinc-200/75 text-black px-1.5 py-0.5 rounded border border-zinc-300/60">.zip</span> files to add to the queue
                </>
              ) : (
                <>
                  Drag &amp; drop one or hundreds of <span className="font-mono bg-zinc-200/75 text-black px-1.5 py-0.5 rounded border border-zinc-300/60">.zip</span> archives here
                </>
              )}
            </p>
            <p className="text-xs font-medium text-zinc-500">
              or click to select multiple files
            </p>
          </div>
        </div>
      </div>

      {/* Bulk Queue Summary & Controls */}
      {queue.length > 0 && (
        <div className="mt-6 space-y-4">
          {/* Compact Monochrome Summary Bar + Progress */}
          <div className="p-4 rounded-xl bg-[#FAFAFA] border border-zinc-200 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Metrics pills */}
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                <span className="px-2.5 py-1 rounded-md bg-white border border-zinc-300 text-black font-semibold">
                  Selected: {counts.total}
                </span>
                <span className="px-2.5 py-1 rounded-md bg-black text-white font-semibold">
                  Uploaded: {counts.uploaded}
                </span>
                <span className="px-2.5 py-1 rounded-md bg-white border border-zinc-200 text-zinc-700">
                  Skipped (dup): {counts.skipped}
                </span>
                <span className="px-2.5 py-1 rounded-md bg-white border border-zinc-200 text-zinc-700">
                  Rejected (&gt;170 KB): {counts.rejected}
                </span>
                <span className="px-2.5 py-1 rounded-md bg-zinc-100 border border-zinc-300 text-black font-semibold">
                  Failed: {counts.failed}
                </span>
              </div>

              {/* Action buttons */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!isUploading && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-black hover:bg-zinc-50 border border-zinc-300 transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Files</span>
                  </button>
                )}

                {counts.failed > 0 && !isUploading && (
                  <button
                    type="button"
                    onClick={handleRetryFailed}
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-black hover:bg-zinc-100 border border-black transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Retry Failed ({counts.failed})</span>
                  </button>
                )}

                {counts.processed > 0 && !isUploading && (
                  <button
                    type="button"
                    onClick={clearCompleted}
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-zinc-700 hover:text-black hover:bg-zinc-50 border border-zinc-300 transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Completed</span>
                  </button>
                )}

                {(counts.queued > 0 || isUploading) && (
                  <button
                    type="button"
                    onClick={handleStartUpload}
                    disabled={isUploading}
                    className={`relative overflow-hidden inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                      isUploading
                        ? 'bg-[#09090B] text-white border border-black shadow-sm cursor-wait upload-shimmer-dark'
                        : 'bg-[#09090B] text-white hover:bg-zinc-800 shadow-xs cursor-pointer'
                    }`}
                  >
                    {isUploading ? (
                      <>
                        <span className="inline-flex items-end gap-0.5 h-3 shrink-0" aria-hidden="true">
                          <span className="w-0.5 h-full bg-white rounded-full upload-bar-1" />
                          <span className="w-0.5 h-full bg-white rounded-full upload-bar-2" />
                          <span className="w-0.5 h-full bg-white rounded-full upload-bar-3" />
                        </span>
                        <span>
                          {counts.uploading > 0
                            ? `Uploading • ${counts.uploading} active`
                            : finalizingCount > 0
                              ? `Finalizing (${finalizingCount})...`
                              : 'Completing...'}
                        </span>
                        <span
                          className="absolute bottom-0 left-0 h-[2px] bg-white/75 transition-all duration-300 ease-out"
                          style={{ width: `${counts.percent}%` }}
                        />
                      </>
                    ) : (
                      <>
                        <span>
                          {counts.queued === 1 ? 'Upload Corpus' : `Upload ${counts.queued} Files`}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                )}

                {counts.queued === 0 && !isUploading && (
                  <button
                    type="button"
                    onClick={clearAllQueue}
                    className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-zinc-600 hover:text-black border border-zinc-200 transition-colors whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Reset Queue</span>
                  </button>
                )}
              </div>
            </div>

            {/* Progress bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-zinc-600">
                <span className="inline-flex items-center gap-2">
                  {isUploading && (
                    <span className="inline-flex items-end gap-0.5 h-2.5 shrink-0" aria-hidden="true">
                      <span className="w-0.5 h-full bg-black rounded-full upload-bar-1" />
                      <span className="w-0.5 h-full bg-black rounded-full upload-bar-2" />
                      <span className="w-0.5 h-full bg-black rounded-full upload-bar-3" />
                    </span>
                  )}
                  <span>
                    {isUploading
                      ? finalizingCount > 0 && counts.uploading === 0
                        ? `Finalizing serial archive naming (${finalizingCount} remaining)...`
                        : `Uploading across ${STORAGE_UPLOAD_CONCURRENCY} parallel streams...`
                      : counts.processed === counts.total
                      ? 'Batch complete'
                      : 'Ready to upload'}
                  </span>
                </span>
                <span className="text-black font-semibold tabular-nums">
                  {counts.processed} / {counts.total} processed ({counts.percent}%)
                </span>
              </div>
              <div className="w-full h-2 bg-zinc-200/90 rounded-full overflow-hidden">
                <div
                  className={`relative h-full bg-[#09090B] rounded-full transition-all duration-300 ease-out overflow-hidden ${
                    isUploading ? 'upload-shimmer-dark' : ''
                  }`}
                  style={{ width: `${counts.percent}%` }}
                />
              </div>
            </div>
          </div>

          {/* Filter pills for large queues */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center p-0.5 bg-zinc-100 rounded-lg border border-zinc-200 text-[11px]">
              {(
                [
                  { id: 'all', label: `All (${counts.total})` },
                  { id: 'uploaded', label: `Uploaded (${counts.uploaded})` },
                  { id: 'skipped', label: `Skipped/Rejected (${counts.skipped + counts.rejected})` },
                  { id: 'failed', label: `Failed (${counts.failed})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setQueueFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-all ${
                    queueFilter === tab.id
                      ? 'bg-black text-white shadow-xs'
                      : 'text-zinc-600 hover:text-black'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {filteredQueue.length > 100 && !showAllItems && (
              <button
                type="button"
                onClick={() => setShowAllItems(true)}
                className="text-xs font-mono text-black underline hover:text-zinc-600"
              >
                Showing first 100 of {filteredQueue.length} — Show all
              </button>
            )}
          </div>

          {/* Scrollable Queue List */}
          <div className="max-h-72 overflow-y-auto rounded-lg border border-zinc-200 divide-y divide-zinc-200 bg-white">
            {visibleQueue.length === 0 ? (
              <div className="p-6 text-center text-xs text-zinc-500">
                No files match this filter.
              </div>
            ) : (
              visibleQueue.map((item) => (
                <div
                  key={item.id}
                  className={`px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs transition-colors ${
                    item.status === 'uploading'
                      ? 'relative overflow-hidden bg-[#FAFAFA] upload-shimmer-light'
                      : 'hover:bg-zinc-50'
                  }`}
                >
                  <div className="flex items-center space-x-2.5 min-w-0">
                    <FileArchive className="w-4 h-4 text-zinc-700 shrink-0" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="font-mono font-medium text-black truncate max-w-[200px] sm:max-w-[320px]"
                          title={item.file.name}
                        >
                          {item.file.name}
                        </span>
                        {isAdmin &&
                          item.status === 'uploaded' &&
                          formatSerialArchiveFilename(item.corpusSeq) && (
                            <span
                              className="text-[10px] font-mono font-semibold text-zinc-700 bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded shrink-0"
                              title={item.storagePath || undefined}
                            >
                              &rarr; {formatSerialArchiveFilename(item.corpusSeq)}
                            </span>
                          )}
                        <span className="text-[10px] font-mono text-zinc-500 shrink-0 whitespace-nowrap">
                          {formatBytes(item.file.size)}
                        </span>
                      </div>
                      {item.reason && (
                        <p className="text-[11px] text-zinc-600 truncate" title={item.reason}>
                          {item.reason}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {renderStatusPill(item)}
                    {item.status !== 'uploading' && !isUploading && (
                      <button
                        type="button"
                        onClick={() => removeQueueItem(item.id)}
                        className="p-1 text-zinc-400 hover:text-black rounded transition-colors"
                        title="Remove from list"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
