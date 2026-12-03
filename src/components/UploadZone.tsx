import React, { useState, useRef, useCallback, useMemo, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase, BUCKET_NAME, formatBytes } from '../lib/supabase';
import {
  chunkArray,
  classifyIncomingFilesByHash,
  classifyUniqueViolationError,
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
  Sliders,
  X,
  ArrowRight,
  AlertCircle,
  Loader2,
  FolderLock,
  RotateCcw,
  Trash2,
  Plus,
} from 'lucide-react';

const MAX_FILE_SIZE_BYTES = MAX_UPLOAD_ZIP_BYTES; // 500 KB
const CONCURRENCY_LIMIT = 6;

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
  const { user } = useAuth();

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [showMetadata, setShowMetadata] = useState(false);
  const [queueFilter, setQueueFilter] = useState<'all' | 'uploaded' | 'skipped' | 'failed'>('all');
  const [showAllItems, setShowAllItems] = useState(false);

  // Default values
  const [datasetName, setDatasetName] = useState('default-corpus');
  const [modelVersion, setModelVersion] = useState('v1.0');

  // Upload states
  const [isUploading, setIsUploading] = useState(false);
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

  const handleCreateMockZip = () => {
    const emptyZipBytes = new Uint8Array([
      0x50, 0x4b, 0x05, 0x06, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    ]);
    const mockFile = new File([emptyZipBytes], 'corpus.zip', { type: 'application/zip' });
    addFilesToQueue([mockFile]);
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

  // Run controlled concurrency pool of 6 parallel uploads
  const runBatch = async (itemsToRun: QueueItem[]) => {
    if (!user || itemsToRun.length === 0) return;

    cancelAutoReset();
    setBatchCompleted(false);
    setIsUploading(true);
    setGlobalError(null);

    try {
      const userId = user.id;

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

      // Pre-fetch matching SHA-256 hashes in chunks (non-failed rows only, avoids 1,000-row cap)
      const existingHashes = new Set<string>();
      const uniqueBatchHashes = Array.from(new Set(resolvedHashes.values()));
      try {
        for (const hashChunk of chunkArray(uniqueBatchHashes, 100)) {
          const { data: existingRows, error: preflightError } = await withTimeout(
            supabase
              .from('corpus_uploads')
              .select('sha256')
              .in('sha256', hashChunk)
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
        }
      } catch (preflightErr) {
        console.warn('Preflight duplicate check skipped:', preflightErr);
      }

      const targetDataset = datasetName.trim() || 'default-corpus';
      const targetVersion = modelVersion.trim() || 'v1.0';
      let anyUploaded = false;

      const processSingleItem = async (item: QueueItem) => {
        // Guard 1: Max 500 KB
        if (item.file.size > MAX_FILE_SIZE_BYTES) {
          updateItem(item.id, {
            status: 'rejected_size',
            reason: 'Exceeds 500 KB limit',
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
          const sanitizedName = uploadFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
          let storagePath = `${userId}/${Date.now()}_${sanitizedName}`;

          const attemptStorageUpload = async (targetPath: string) => {
            const bytes = await uploadFile.arrayBuffer();
            const bodyBlob = new Blob([bytes], { type: safeMimeType });
            return await withTimeout(
              supabase.storage
                .from(BUCKET_NAME)
                .upload(targetPath, bodyBlob, {
                  cacheControl: '3600',
                  upsert: false,
                  contentType: safeMimeType,
                }),
              30000,
              'Storage upload timed out'
            );
          };

          let { error: storageError } = await attemptStorageUpload(storagePath);

          // If two different requests hit same timestamp key, retry with incremented timestamp
          if (
            storageError &&
            (storageError.message.toLowerCase().includes('already exists') ||
              (storageError as { statusCode?: string }).statusCode === '409')
          ) {
            storagePath = `${userId}/${Date.now() + 1}_${item.id.slice(0, 6)}_${sanitizedName}`;
            const retryRes = await attemptStorageUpload(storagePath);
            storageError = retryRes.error;
          }

          // Retry once after short backoff on transient mobile/network fetch interruptions
          if (storageError && isTransientNetworkUploadError(storageError.message)) {
            await new Promise((resolve) => setTimeout(resolve, 400));
            const retryNetworkRes = await attemptStorageUpload(storagePath);
            storageError = retryNetworkRes.error;
          }

          if (storageError) {
            if (fileSha256) existingHashes.delete(fileSha256);
            const rawMsg = storageError.message || 'Storage upload failed';
            const reason = rawMsg.toLowerCase().includes('row-level security')
              ? `Storage RLS rejected upload (${rawMsg})`
              : isTransientNetworkUploadError(rawMsg)
              ? `${rawMsg} — check network/VPN connection or re-select the .zip from local Downloads and retry`
              : rawMsg;
            updateItem(item.id, {
              status: 'failed',
              reason,
            });
            return;
          }

          uploadedStoragePath = storagePath;

          const batchId = crypto.randomUUID();
          pendingBatchId = batchId;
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

          let { data: insertedRow, error: dbError } = await withTimeout(
            supabase
              .from('corpus_uploads')
              .insert([uploadRecord])
              .select('*')
              .single(),
            20000,
            'Database insert timed out'
          );

          if (
            dbError &&
            (dbError.code === 'PGRST204' || dbError.message.toLowerCase().includes('sha256'))
          ) {
            const { sha256: _ignored, ...legacyRecord } = uploadRecord;
            ({ data: insertedRow, error: dbError } = await withTimeout(
              supabase
                .from('corpus_uploads')
                .insert([legacyRecord])
                .select('*')
                .single(),
              20000,
              'Database insert retry timed out'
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
              : rawDbMsg;
            updateItem(item.id, {
              status: 'failed',
              reason,
            });
            return;
          }

          dbCommitted = true;
          anyUploaded = true;
          const corpusSeq =
            typeof (insertedRow as { corpus_seq?: unknown })?.corpus_seq === 'number'
              ? (insertedRow as { corpus_seq: number }).corpus_seq
              : null;

          updateItem(item.id, {
            status: 'uploaded',
            reason: undefined,
            sha256: fileSha256,
            corpusSeq,
            batchId,
            storagePath,
          });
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
          updateItem(item.id, {
            status: 'failed',
            reason: err instanceof Error ? err.message : 'Unexpected upload error',
          });
        }
      };

      let cursor = 0;
      const workerCount = Math.min(CONCURRENCY_LIMIT, itemsToRun.length);
      const workers = Array.from({ length: workerCount }, async () => {
        while (cursor < itemsToRun.length) {
          const nextItem = itemsToRun[cursor++];
          if (nextItem) {
            await processSingleItem(nextItem);
          }
        }
      });

      await Promise.all(workers);

      if (anyUploaded && onUploadSuccess) {
        onUploadSuccess();
      }
      setBatchCompleted(true);
    } catch (err) {
      console.error('Bulk upload error:', err);
      setGlobalError(err instanceof Error ? err.message : 'Bulk upload failed unexpectedly.');
    } finally {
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
          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-medium bg-zinc-100 text-zinc-700 border border-zinc-200 whitespace-nowrap shrink-0">
            Queued
          </span>
        );
      case 'uploading':
        return (
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-zinc-200 text-black border border-zinc-400 animate-pulse whitespace-nowrap shrink-0">
            <Loader2 className="w-2.5 h-2.5 animate-spin text-black" />
            <span>Uploading</span>
          </span>
        );
      case 'uploaded':
        return (
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-black text-white whitespace-nowrap shrink-0">
            <CheckCircle2 className="w-2.5 h-2.5 text-white" />
            <span>{item.corpusSeq != null ? `Uploaded #${item.corpusSeq}` : 'Uploaded'}</span>
          </span>
        );
      case 'skipped_duplicate':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-medium bg-white text-zinc-700 border border-zinc-300 whitespace-nowrap shrink-0">
            Skipped (Duplicate)
          </span>
        );
      case 'rejected_size':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-medium bg-white text-zinc-700 border border-zinc-300 whitespace-nowrap shrink-0">
            Rejected (&gt;500 KB)
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-zinc-100 text-black border border-zinc-400 whitespace-nowrap shrink-0">
            <AlertCircle className="w-2.5 h-2.5 text-black" />
            <span>Failed</span>
          </span>
        );
    }
  };

  return (
    <div className="w-full bg-white border border-zinc-200 rounded-xl p-6 sm:p-7 shadow-sm">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-5 border-b border-zinc-200">
        <div>
          <h2 className="text-lg font-bold text-black flex flex-wrap items-center gap-2">
            <span>Frictionless Corpus Ingestion</span>
            <span className="text-[10px] px-2 py-0.5 rounded font-mono font-bold bg-zinc-100 text-zinc-900 border border-zinc-300 uppercase shrink-0 whitespace-nowrap">
              .ZIP ONLY • MAX 500 KB • BULK READY
            </span>
          </h2>
          <p className="text-xs text-zinc-600 mt-1 font-sans">
            Drop one or hundreds of <code className="text-black font-mono bg-zinc-100 border border-zinc-200 px-1 py-0.5 rounded">.zip</code> corpus archives at once. Processed smoothly with 6 parallel uploads.
          </p>
        </div>

        {/* Quick test generator button */}
        <button
          type="button"
          onClick={handleCreateMockZip}
          disabled={isUploading}
          className="inline-flex items-center space-x-1.5 text-xs text-zinc-800 hover:text-black px-3 py-1.5 rounded-lg border border-zinc-300 hover:border-zinc-500 bg-white hover:bg-zinc-50 transition-colors self-start sm:self-auto font-medium shrink-0 whitespace-nowrap disabled:opacity-50"
          title="Create a sample corpus.zip in memory to test"
        >
          <FileArchive className="w-3.5 h-3.5 text-black" />
          <span>Use Sample corpus.zip</span>
        </button>
      </div>

      {/* Global Error Banner */}
      {globalError && (
        <div className="mb-5 p-4 rounded-lg bg-zinc-100 border border-zinc-300 text-black text-xs flex items-start space-x-3">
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
        className={`relative border border-dashed rounded-xl text-center transition-all ${
          queue.length > 0 ? 'p-5 sm:p-6' : 'p-8 sm:p-12'
        } ${
          isDragging
            ? 'border-black bg-zinc-100'
            : isUploading
            ? 'border-zinc-300 bg-[#FAFAFA] cursor-not-allowed'
            : 'border-zinc-300 hover:border-zinc-500 bg-[#FAFAFA] hover:bg-zinc-100/70 cursor-pointer'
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

        <div className="flex flex-col items-center justify-center space-y-2.5">
          <div
            className={`p-3 rounded-xl transition-all ${
              isDragging
                ? 'bg-black text-white'
                : 'bg-white text-black border border-zinc-200 shadow-xs'
            }`}
          >
            <UploadCloud className={queue.length > 0 ? 'w-6 h-6' : 'w-8 h-8'} />
          </div>

          <div className="space-y-1">
            <p className="text-sm font-semibold text-black">
              {queue.length > 0 ? (
                <>Drop more <span className="font-mono bg-zinc-200/70 px-1.5 py-0.5 rounded text-black">.zip</span> files to add to the queue</>
              ) : (
                <>Drag &amp; drop one or hundreds of <span className="font-mono bg-zinc-200/70 px-1.5 py-0.5 rounded text-black">.zip</span> archives here</>
              )}
            </p>
            <p className="text-xs text-zinc-600">
              or click to select multiple files •{' '}
              <span className="font-mono font-medium text-zinc-800">.ZIP ONLY • MAX 500 KB</span>
            </p>
          </div>

          {queue.length === 0 && (
            <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full text-[11px] font-mono text-zinc-600 bg-white border border-zinc-200">
              <FolderLock className="w-3.5 h-3.5 text-black" />
              <span>
                Strict RLS Path:{' '}
                <code className="text-black font-semibold">
                  {user?.id?.slice(0, 8)}.../timestamp_corpus.zip
                </code>
              </span>
            </div>
          )}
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
                  Rejected (&gt;500 KB): {counts.rejected}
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

                {counts.queued > 0 && (
                  <button
                    type="button"
                    onClick={handleStartUpload}
                    disabled={isUploading}
                    className="inline-flex items-center space-x-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-black text-white hover:bg-zinc-800 shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    {isUploading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                        <span>Uploading ({counts.uploading} active)...</span>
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
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-mono text-zinc-600">
                <span>
                  {isUploading
                    ? `Processing batch (${CONCURRENCY_LIMIT} parallel uploads)...`
                    : counts.processed === counts.total
                    ? 'Batch complete'
                    : 'Ready to upload'}
                </span>
                <span className="text-black font-semibold">
                  {counts.processed} / {counts.total} processed ({counts.percent}%)
                </span>
              </div>
              <div className="w-full h-1.5 bg-zinc-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-black transition-all duration-200"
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
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-zinc-50 transition-colors"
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

      {/* Subtle Metadata Accordion (Collapsed by default) */}
      <div className="mt-5 pt-4 border-t border-zinc-200">
        <button
          type="button"
          onClick={() => setShowMetadata(!showMetadata)}
          className="inline-flex items-center space-x-2 text-xs font-medium text-zinc-600 hover:text-black transition-colors"
        >
          <Sliders className="w-3.5 h-3.5 text-zinc-600" />
          <span>{showMetadata ? 'Hide' : 'Show'} Optional Dataset Metadata</span>
          <span className="text-[10px] text-zinc-500 font-mono">
            ({datasetName} • {modelVersion})
          </span>
        </button>

        {showMetadata && (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-lg bg-[#FAFAFA] border border-zinc-200">
            <div>
              <label className="block text-xs font-medium text-zinc-800 mb-1">
                Dataset Name
              </label>
              <input
                type="text"
                value={datasetName}
                onChange={(e) => setDatasetName(e.target.value)}
                placeholder="default-corpus"
                className="w-full bg-white border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg px-3 py-2 text-xs text-black font-mono transition-colors"
              />
              <p className="text-[10px] text-zinc-500 mt-1">
                Logical partition for your training or evaluation set.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-800 mb-1">
                Model Version
              </label>
              <input
                type="text"
                value={modelVersion}
                onChange={(e) => setModelVersion(e.target.value)}
                placeholder="v1.0"
                className="w-full bg-white border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg px-3 py-2 text-xs text-black font-mono transition-colors"
              />
              <p className="text-[10px] text-zinc-500 mt-1">
                Target architecture or version tag for downstream processing.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
