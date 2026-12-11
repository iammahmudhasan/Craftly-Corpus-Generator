import React, { useState, useRef, useCallback, useMemo, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase, supabaseUrl, BUCKET_NAME, formatBytes } from '../lib/supabase';
import { fetchWithNetworkRetry } from '../lib/networkRetry';
import { type R12Summary } from '../lib/r12Validator';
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
  Ban,
} from 'lucide-react';

const MAX_FILE_SIZE_BYTES = MAX_UPLOAD_ZIP_BYTES; // 5 MB
// Serialize Postgres DB commits cleanly in 25-row batch transactions while pipelining
// 12x parallel Storage uploads and parallel batch serial-storage finalization.
const CONCURRENCY_LIMIT = 1;
const STORAGE_UPLOAD_CONCURRENCY = 12;
const FINALIZE_CONCURRENCY = 6;
const DB_COMMIT_BATCH_SIZE = 20;
const FINALIZE_BATCH_SIZE = 25;
const DUPLICATE_CHECK_CHUNK_SIZE = 100;
const CONSECUTIVE_FAILURE_WARNING_THRESHOLD = 4;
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
  | 'cancelled'
  | 'failed';

interface QueueItem {
  id: string;
  file: File;
  status: BulkItemStatus;
  reason?: string;
  sha256?: string | null;
  contentSha256?: string | null;
  v21BatchId?: string | null;
  v21CaseIds?: string[];
  v21CaseRawHashes?: string[];
  formatVersion?: string | null;
  r12Summary?: R12Summary | null;
  corpusSeq?: number | null;
  batchId?: string;
  storagePath?: string;
}

interface DuplicateCheckRpcRow {
  item_id: string;
  is_duplicate: boolean;
  match_type: string | null;
  reason: string | null;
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
  const [isCancelling, setIsCancelling] = useState(false);
  const [isCheckingDuplicates, setIsCheckingDuplicates] = useState(false);
  const [finalizingCount, setFinalizingCount] = useState(0);
  const [consecutiveFailureBurst, setConsecutiveFailureBurst] = useState(0);
  const [batchCompleted, setBatchCompleted] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const autoResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelRequestedRef = useRef(false);
  const uploadAbortControllerRef = useRef<AbortController | null>(null);

  const cancelAutoReset = useCallback(() => {
    if (autoResetTimerRef.current) {
      clearTimeout(autoResetTimerRef.current);
      autoResetTimerRef.current = null;
    }
  }, []);

  const checkServerDuplicatesForItems = useCallback(
    async (items: QueueItem[]): Promise<{ dupMap: Map<string, string>; checkFailed: boolean }> => {
      const dupMap = new Map<string, string>();
      if (!user || items.length === 0) {
        return { dupMap, checkFailed: false };
      }

      const payloadItems = items
        .filter((it) =>
          Boolean(
            it.sha256 ||
              it.contentSha256 ||
              it.v21BatchId ||
              it.v21CaseRawHashes?.length ||
              it.v21CaseIds?.length
          )
        )
        .map((it) => ({
          id: it.id,
          sha256: it.sha256 ?? null,
          content_sha256: it.contentSha256 ?? null,
          batch_id: it.v21BatchId ?? null,
          case_raw_hashes: it.v21CaseRawHashes ?? [],
          case_ids: it.v21CaseIds ?? [],
        }));

      if (payloadItems.length === 0) {
        return { dupMap, checkFailed: false };
      }

      let checkFailed = false;
      const runRpcChunk = createConcurrencyLimiter(3);
      await Promise.all(
        chunkArray(payloadItems, DUPLICATE_CHECK_CHUNK_SIZE).map((chunk) =>
          runRpcChunk(async () => {
            for (let attempt = 0; attempt < 2; attempt++) {
              try {
                const { data, error } = await withTimeout(
                  supabase.rpc('check_corpus_duplicates_batch', { p_items: chunk }),
                  25000,
                  'Duplicate check timed out'
                );
                if (!error && Array.isArray(data)) {
                  for (const row of data as DuplicateCheckRpcRow[]) {
                    if (row.is_duplicate && row.item_id) {
                      dupMap.set(row.item_id, row.reason || 'Already uploaded (duplicate corpus)');
                    }
                  }
                  return;
                }
              } catch {
                // Retry once on transient timeout/network error
              }
              if (attempt === 0) {
                await new Promise((resolve) => setTimeout(resolve, 250));
              }
            }
            checkFailed = true;
          })
        )
      );

      // Legacy fallback: if global RPC wasn't available yet, fall back to own-row SHA-256 check
      if (checkFailed) {
        try {
          const ownHashes = Array.from(
            new Set(payloadItems.map((p) => p.sha256).filter((h): h is string => Boolean(h)))
          );
          const foundOwn = new Set<string>();
          await Promise.all(
            chunkArray(ownHashes, 200).map(async (hashChunk) => {
              const { data: existingRows, error: ownErr } = await withTimeout(
                supabase
                  .from('corpus_uploads')
                  .select('sha256')
                  .in('sha256', hashChunk)
                  .eq('is_trashed', false)
                  .neq('status', 'failed'),
                5000,
                'Own duplicate check timed out'
              );
              if (!ownErr && existingRows) {
                for (const row of existingRows as { sha256: string | null }[]) {
                  if (row.sha256) foundOwn.add(row.sha256);
                }
              }
            })
          );
          if (foundOwn.size > 0) {
            for (const p of payloadItems) {
              if (p.sha256 && foundOwn.has(p.sha256) && !dupMap.has(p.id)) {
                dupMap.set(p.id, 'Already uploaded (exact file match)');
              }
            }
          }
        } catch {
          // Database BEFORE INSERT trigger still enforces duplicate rejection atomically
        }
      }

      return { dupMap, checkFailed };
    },
    [user]
  );

  const addFilesToQueue = useCallback(async (fileList: FileList | File[]) => {
    cancelAutoReset();
    setBatchCompleted(false);
    setGlobalError(null);
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const snapLimit = createConcurrencyLimiter(16);
    const candidates: IncomingHashCandidate<File>[] = await Promise.all(
      incoming.map((file) =>
        snapLimit(async () => {
          const id = crypto.randomUUID();
          let snappedFile = file;
          let sha256: string | null = null;
          let contentSha256: string | null = null;
          let v21BatchId: string | null = null;
          let v21CaseIds: string[] = [];
          let v21CaseRawHashes: string[] = [];
          let validationError: string | null = null;
          let r12Summary: R12Summary | null = null;
          let readError: string | null = null;
          if (isValidZipFileMeta(file.name, file.type) && file.size <= MAX_FILE_SIZE_BYTES) {
            const snap = await snapshotZipFileToMemory(file);
            snappedFile = snap.file;
            sha256 = snap.sha256;
            contentSha256 = snap.contentSha256;
            v21BatchId = snap.v21BatchId;
            v21CaseIds = snap.v21CaseIds;
            v21CaseRawHashes = snap.v21CaseRawHashes;
            validationError = snap.r12Defect ?? null;
            r12Summary = snap.r12Summary ?? null;
            readError = snap.readError;
          }
          return {
            id,
            file: snappedFile,
            name: file.name,
            size: file.size,
            type: file.type,
            sha256,
            contentSha256,
            v21BatchId,
            v21CaseIds,
            v21CaseRawHashes,
            validationError,
            r12Summary,
            readError,
          };
        })
      )
    );

    let addedQueued: QueueItem[] = [];
    setQueue((prev) => {
      const activeItems = prev.filter(
        (item) => item.status === 'queued' || item.status === 'uploading' || item.status === 'uploaded'
      );
      const existingActiveHashes = activeItems
        .map((item) => item.sha256)
        .filter((h): h is string => typeof h === 'string' && h.length === 64);
      const existingActiveContentHashes = activeItems
        .map((item) => item.contentSha256)
        .filter((h): h is string => typeof h === 'string' && h.length === 64);
      const existingActiveCaseRawHashes = activeItems.flatMap((item) => item.v21CaseRawHashes ?? []);

      const additions = classifyIncomingFilesByHash(
        candidates,
        existingActiveHashes,
        MAX_FILE_SIZE_BYTES,
        existingActiveContentHashes,
        existingActiveCaseRawHashes
      );
      addedQueued = additions.filter((item) => item.status === 'queued');
      return [...prev, ...additions];
    });

    if (addedQueued.length > 0 && user) {
      setIsCheckingDuplicates(true);
      try {
        const { dupMap } = await checkServerDuplicatesForItems(addedQueued);
        if (dupMap.size > 0) {
          setQueue((prev) =>
            prev.map((item) =>
              item.status === 'queued' && dupMap.has(item.id)
                ? {
                    ...item,
                    status: 'skipped_duplicate',
                    reason: dupMap.get(item.id) || 'Already uploaded (duplicate corpus)',
                  }
                : item
            )
          );
        }
      } finally {
        setIsCheckingDuplicates(false);
      }
    }
  }, [cancelAutoReset, checkServerDuplicatesForItems, user]);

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

  const updateItemsBatch = (patches: Map<string, Partial<QueueItem>>) => {
    if (patches.size === 0) return;
    setQueue((prev) =>
      prev.map((item) => {
        const patch = patches.get(item.id);
        return patch ? { ...item, ...patch } : item;
      })
    );
  };

  const removeQueueItem = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const clearCompleted = () => {
    cancelAutoReset();
    setBatchCompleted(false);
    setConsecutiveFailureBurst(0);
    setQueue((prev) =>
      prev.filter(
        (item) =>
          item.status === 'queued' ||
          item.status === 'uploading' ||
          item.status === 'failed' ||
          item.status === 'cancelled'
      )
    );
    setShowAllItems(false);
  };

  const clearAllQueue = () => {
    if (isUploading) return;
    cancelAutoReset();
    setBatchCompleted(false);
    setConsecutiveFailureBurst(0);
    setQueue([]);
    setGlobalError(null);
    setQueueFilter('all');
    setShowAllItems(false);
  };

  const handleCancelUpload = useCallback(() => {
    if (!isUploading) return;
    cancelRequestedRef.current = true;
    setIsCancelling(true);
    uploadAbortControllerRef.current?.abort();
    setQueue((prev) =>
      prev.map((item) =>
        item.status === 'queued'
          ? { ...item, status: 'cancelled', reason: 'Cancelled by user' }
          : item
      )
    );
  }, [isUploading]);

  // Run controlled concurrency pool to prevent DB lock & PgBouncer saturation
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

      // Ensure all queued files are memory-backed and have resolved SHA-256 + inner content hashes
      const resolvedHashes = new Map<string, string>();
      const resolvedContentHashes = new Map<string, string>();
      const resolvedCaseRawHashes = new Map<string, string[]>();
      const resolvedV21BatchIds = new Map<string, string>();
      const resolvedV21CaseIds = new Map<string, string[]>();
      const memoryFiles = new Map<string, File>();

      const prepLimit = createConcurrencyLimiter(16);
      await Promise.all(
        itemsToRun.map((item) =>
          prepLimit(async () => {
            if (item.file.size > MAX_FILE_SIZE_BYTES) return;
            if (item.sha256 && (item.contentSha256 !== undefined || item.v21CaseRawHashes !== undefined)) {
              resolvedHashes.set(item.id, item.sha256);
              if (item.contentSha256) resolvedContentHashes.set(item.id, item.contentSha256);
              if (item.v21BatchId) resolvedV21BatchIds.set(item.id, item.v21BatchId);
              if (item.v21CaseIds?.length) resolvedV21CaseIds.set(item.id, item.v21CaseIds);
              if (item.v21CaseRawHashes?.length) resolvedCaseRawHashes.set(item.id, item.v21CaseRawHashes);
              memoryFiles.set(item.id, item.file);
              return;
            }
            const snap = await snapshotZipFileToMemory(item.file);
            memoryFiles.set(item.id, snap.file);
            if (snap.sha256) resolvedHashes.set(item.id, snap.sha256);
            if (snap.contentSha256) resolvedContentHashes.set(item.id, snap.contentSha256);
            if (snap.v21BatchId) resolvedV21BatchIds.set(item.id, snap.v21BatchId);
            if (snap.v21CaseIds.length) resolvedV21CaseIds.set(item.id, snap.v21CaseIds);
            if (snap.v21CaseRawHashes.length) resolvedCaseRawHashes.set(item.id, snap.v21CaseRawHashes);
          })
        )
      );

      if (cancelRequestedRef.current) {
        return;
      }

      // Global RLS-safe preflight duplicate check across ALL active uploads + inner V21 cases
      setIsCheckingDuplicates(true);
      const enrichedItemsForCheck: QueueItem[] = itemsToRun.map((item) => ({
        ...item,
        sha256: resolvedHashes.get(item.id) ?? item.sha256 ?? null,
        contentSha256: resolvedContentHashes.get(item.id) ?? item.contentSha256 ?? null,
        v21BatchId: resolvedV21BatchIds.get(item.id) ?? item.v21BatchId ?? null,
        v21CaseIds: resolvedV21CaseIds.get(item.id) ?? item.v21CaseIds ?? [],
        v21CaseRawHashes: resolvedCaseRawHashes.get(item.id) ?? item.v21CaseRawHashes ?? [],
      }));
      const { dupMap: serverDuplicateReasons } = await checkServerDuplicatesForItems(enrichedItemsForCheck)
        .finally(() => setIsCheckingDuplicates(false));

      const existingHashes = new Set<string>();
      const existingContentHashes = new Set<string>();
      const existingCaseRawHashes = new Set<string>();
      const preflightPatches = new Map<string, Partial<QueueItem>>();
      const uploadableItems: QueueItem[] = [];

      for (const item of itemsToRun) {
        if (item.file.size > MAX_FILE_SIZE_BYTES) {
          preflightPatches.set(item.id, {
            status: 'rejected_size',
            reason: 'Exceeds 5 MB limit',
          });
          continue;
        }

        const preflightDupReason = serverDuplicateReasons.get(item.id);
        if (preflightDupReason) {
          preflightPatches.set(item.id, {
            status: 'skipped_duplicate',
            reason: preflightDupReason,
            sha256: resolvedHashes.get(item.id) ?? item.sha256 ?? null,
            contentSha256: resolvedContentHashes.get(item.id) ?? item.contentSha256 ?? null,
          });
          continue;
        }

        const fileSha256 = resolvedHashes.get(item.id) ?? item.sha256 ?? null;
        const fileContentSha256 = resolvedContentHashes.get(item.id) ?? item.contentSha256 ?? null;
        const fileCaseRawHashes = resolvedCaseRawHashes.get(item.id) ?? item.v21CaseRawHashes ?? [];

        if (fileSha256 && existingHashes.has(fileSha256)) {
          preflightPatches.set(item.id, {
            status: 'skipped_duplicate',
            reason: 'Duplicate file content (SHA-256)',
            sha256: fileSha256,
            contentSha256: fileContentSha256,
          });
          continue;
        }
        if (fileContentSha256 && existingContentHashes.has(fileContentSha256)) {
          preflightPatches.set(item.id, {
            status: 'skipped_duplicate',
            reason: 'Duplicate inner archive data (matching ZIP contents)',
            sha256: fileSha256,
            contentSha256: fileContentSha256,
          });
          continue;
        }
        if (fileCaseRawHashes.length > 0 && fileCaseRawHashes.some((h) => existingCaseRawHashes.has(h))) {
          preflightPatches.set(item.id, {
            status: 'skipped_duplicate',
            reason: 'Duplicate inner corpus case data in batch',
            sha256: fileSha256,
            contentSha256: fileContentSha256,
          });
          continue;
        }

        if (fileSha256) existingHashes.add(fileSha256);
        if (fileContentSha256) existingContentHashes.add(fileContentSha256);
        for (const h of fileCaseRawHashes) existingCaseRawHashes.add(h);
        uploadableItems.push(item);
      }
      updateItemsBatch(preflightPatches);

      if (uploadableItems.length === 0 || cancelRequestedRef.current) {
        setBatchCompleted(true);
        return;
      }

      const targetDataset = DEFAULT_DATASET_NAME;
      const targetVersion = DEFAULT_MODEL_VERSION;
      const runDbInsert = createConcurrencyLimiter(CONCURRENCY_LIMIT);
      const runFinalize = createConcurrencyLimiter(Math.min(3, FINALIZE_CONCURRENCY));
      let anyUploaded = false;
      let consecutiveFailures = 0;

      const recordFailureBurst = (countDelta = 1) => {
        consecutiveFailures += countDelta;
        if (consecutiveFailures >= CONSECUTIVE_FAILURE_WARNING_THRESHOLD) {
          setConsecutiveFailureBurst(consecutiveFailures);
        }
      };

      const resetFailureBurst = () => {
        if (consecutiveFailures > 0) {
          consecutiveFailures = 0;
          setConsecutiveFailureBurst(0);
        }
      };

      interface StagedUploadCandidate {
        item: QueueItem;
        batchId: string;
        storagePath: string;
        originalFilename: string;
        fileSizeBytes: number;
        mimeType: string;
        sha256: string | null;
        contentSha256: string | null;
        v21BatchId: string | null;
        v21CaseIds: string[];
        v21CaseRawHashes: string[];
      }

      interface FinalizeCandidate {
        itemId: string;
        uploadId: string;
        batchId: string;
        sha256: string | null;
        contentSha256: string | null;
      }

      interface BatchSubmitRpcRow {
        item_id: string;
        status: string;
        reason: string | null;
        upload_id: string | null;
        corpus_seq: number | null;
        storage_path: string | null;
      }

      const stagedForDb: StagedUploadCandidate[] = [];
      const finalizeBuffer: FinalizeCandidate[] = [];
      const storageCleanupBuffer: string[] = [];
      let storageDone = false;
      let dbDone = false;

      const releaseFingerprintsFor = (cand: StagedUploadCandidate) => {
        if (cand.sha256) existingHashes.delete(cand.sha256);
        if (cand.contentSha256) existingContentHashes.delete(cand.contentSha256);
        for (const h of cand.v21CaseRawHashes) existingCaseRawHashes.delete(h);
      };

      const cleanupStorageObjects = async (paths: string[]) => {
        if (paths.length === 0) return;
        for (const chunk of chunkArray(paths, 100)) {
          await supabase.storage.from(BUCKET_NAME).remove(chunk).catch(() => {});
        }
      };

      const commitChunkFallbackSingle = async (chunk: StagedUploadCandidate[]) => {
        const patches = new Map<string, Partial<QueueItem>>();
        const cleanupPaths: string[] = [];

        for (const cand of chunk) {
          if (cancelRequestedRef.current) {
            cleanupPaths.push(cand.storagePath);
            releaseFingerprintsFor(cand);
            patches.set(cand.item.id, { status: 'cancelled', reason: 'Cancelled by user' });
            continue;
          }

          let activeRecord: Record<string, unknown> = {
            batch_id: cand.batchId,
            uploaded_by: userId,
            original_filename: cand.originalFilename,
            storage_path: cand.storagePath,
            file_size_bytes: cand.fileSizeBytes,
            sha256: cand.sha256,
            ...(cand.contentSha256 ? { content_sha256: cand.contentSha256 } : {}),
            ...(cand.v21BatchId ? { v21_batch_id: cand.v21BatchId } : {}),
            ...(cand.v21CaseRawHashes.length > 0 ? { v21_case_raw_hashes: cand.v21CaseRawHashes } : {}),
            mime_type: cand.mimeType,
            dataset_name: targetDataset,
            model_version: targetVersion,
            status: 'queued' as const,
          };

          let insertedRow: { id?: string; corpus_seq?: number | null } | null = null;
          let dbError: { code?: string; message: string } | null = null;

          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              const res = await runDbInsert(() =>
                withTimeout(
                  supabase.from('corpus_uploads').insert([activeRecord]).select('id, corpus_seq').single(),
                  20000,
                  'Database insert timed out'
                )
              );
              insertedRow = (res.data as { id?: string; corpus_seq?: number | null } | null) ?? null;
              dbError = res.error;
            } catch (err) {
              dbError = { message: err instanceof Error ? err.message : 'Database insert timed out' };
            }

            if (dbError && dbError.code === 'PGRST204') {
              const nextRec = { ...activeRecord };
              delete nextRec.v21_batch_id;
              delete nextRec.v21_case_raw_hashes;
              delete nextRec.content_sha256;
              activeRecord = nextRec;
              continue;
            }

            if (!dbError && insertedRow) break;
            const msg = dbError?.message || '';
            const isRetryable =
              isDatabaseOrGatewayTimeoutError(msg) ||
              msg.toLowerCase().includes('deadlock') ||
              msg.toLowerCase().includes('500');
            if (!isRetryable || attempt === 2 || cancelRequestedRef.current) break;
            await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
          }

          if (!dbError && insertedRow?.id) {
            anyUploaded = true;
            resetFailureBurst();
            patches.set(cand.item.id, {
              status: 'uploaded',
              reason: undefined,
              sha256: cand.sha256,
              contentSha256: cand.contentSha256,
              corpusSeq: typeof insertedRow.corpus_seq === 'number' ? insertedRow.corpus_seq : null,
              batchId: cand.batchId,
              storagePath: cand.storagePath,
            });
            finalizeBuffer.push({
              itemId: cand.item.id,
              uploadId: insertedRow.id,
              batchId: cand.batchId,
              sha256: cand.sha256,
              contentSha256: cand.contentSha256,
            });
          } else {
            cleanupPaths.push(cand.storagePath);
            const rawMsg = dbError?.message || 'Database insert failed';
            const isUnique =
              !rawMsg.toLowerCase().includes('corpus_seq') &&
              (dbError?.code === '23505' ||
                rawMsg.includes('23505') ||
                rawMsg.toLowerCase().includes('duplicate'));
            if (isUnique) {
              patches.set(cand.item.id, classifyUniqueViolationError(rawMsg));
            } else {
              releaseFingerprintsFor(cand);
              recordFailureBurst();
              patches.set(cand.item.id, {
                status: 'failed',
                reason: formatUploadFailureReason(rawMsg),
              });
            }
          }
        }

        updateItemsBatch(patches);
        if (cleanupPaths.length > 0) {
          storageCleanupBuffer.push(...cleanupPaths);
        }
      };

      const commitBatchToDb = async (chunk: StagedUploadCandidate[]) => {
        if (chunk.length === 0) return;

        const rpcPayload = chunk.map((cand) => ({
          id: cand.item.id,
          batch_id: cand.batchId,
          original_filename: cand.originalFilename,
          storage_path: cand.storagePath,
          file_size_bytes: cand.fileSizeBytes,
          sha256: cand.sha256,
          content_sha256: cand.contentSha256,
          v21_batch_id: cand.v21BatchId,
          case_raw_hashes: cand.v21CaseRawHashes,
          case_ids: cand.v21CaseIds,
          mime_type: cand.mimeType,
          dataset_name: targetDataset,
          model_version: targetVersion,
          format_version: cand.item.formatVersion ?? 'r12.1-zip/1',
          r12_summary: cand.item.r12Summary ?? null,
        }));

        let rpcRows: BatchSubmitRpcRow[] | null = null;
        let rpcError: { code?: string; message: string } | null = null;

        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const res = await runDbInsert(() =>
              withTimeout(
                supabase.rpc('submit_corpus_uploads_batch', { p_items: rpcPayload }),
                45000,
                'Batch database commit timed out'
              )
            );
            if (!res.error && Array.isArray(res.data)) {
              rpcRows = res.data as BatchSubmitRpcRow[];
              rpcError = null;
              break;
            }
            rpcError = res.error;
          } catch (err) {
            rpcError = { message: err instanceof Error ? err.message : 'Batch database commit timed out' };
          }

          if (rpcError?.code === 'PGRST202' || rpcError?.message?.toLowerCase().includes('submit_corpus_uploads_batch')) {
            await commitChunkFallbackSingle(chunk);
            return;
          }

          // Check whether the timed-out batch actually committed in Postgres before retrying
          const msg = rpcError?.message || '';
          const isTimeoutOrLock =
            isDatabaseOrGatewayTimeoutError(msg) ||
            msg.toLowerCase().includes('deadlock') ||
            msg.toLowerCase().includes('500');

          if (isTimeoutOrLock) {
            try {
              const { data: existingCommitted } = await withTimeout(
                supabase
                  .from('corpus_uploads')
                  .select('id, batch_id, corpus_seq, storage_path')
                  .in(
                    'batch_id',
                    chunk.map((c) => c.batchId)
                  ),
                6000,
                'Batch verification timed out'
              );
              if (existingCommitted && existingCommitted.length > 0) {
                const byBatch = new Map<string, { id: string; corpus_seq: number | null; storage_path: string }>();
                for (const r of existingCommitted as { id: string; batch_id: string; corpus_seq: number | null; storage_path: string }[]) {
                  byBatch.set(r.batch_id, r);
                }
                const patches = new Map<string, Partial<QueueItem>>();
                const remaining: StagedUploadCandidate[] = [];
                for (const cand of chunk) {
                  const committed = byBatch.get(cand.batchId);
                  if (committed) {
                    anyUploaded = true;
                    resetFailureBurst();
                    patches.set(cand.item.id, {
                      status: 'uploaded',
                      reason: undefined,
                      sha256: cand.sha256,
                      contentSha256: cand.contentSha256,
                      corpusSeq: committed.corpus_seq,
                      batchId: cand.batchId,
                      storagePath: committed.storage_path,
                    });
                    finalizeBuffer.push({
                      itemId: cand.item.id,
                      uploadId: committed.id,
                      batchId: cand.batchId,
                      sha256: cand.sha256,
                      contentSha256: cand.contentSha256,
                    });
                  } else {
                    remaining.push(cand);
                  }
                }
                updateItemsBatch(patches);
                if (remaining.length === 0) return;
                chunk = remaining;
              }
            } catch {
              // Proceed to retry
            }
          }

          if (!isTimeoutOrLock || attempt === 2) break;
          await new Promise((r) => setTimeout(r, 450 * (attempt + 1) + Math.floor(Math.random() * 250)));
        }

        if (rpcRows) {
          const candById = new Map(chunk.map((c) => [c.item.id, c]));
          const patches = new Map<string, Partial<QueueItem>>();

          for (const row of rpcRows) {
            const cand = candById.get(row.item_id);
            if (!cand) continue;
            if (row.status === 'uploaded' && row.upload_id) {
              anyUploaded = true;
              resetFailureBurst();
              patches.set(cand.item.id, {
                status: 'uploaded',
                reason: undefined,
                sha256: cand.sha256,
                contentSha256: cand.contentSha256,
                corpusSeq: typeof row.corpus_seq === 'number' ? row.corpus_seq : null,
                batchId: cand.batchId,
                storagePath: row.storage_path || cand.storagePath,
              });
              finalizeBuffer.push({
                itemId: cand.item.id,
                uploadId: row.upload_id,
                batchId: cand.batchId,
                sha256: cand.sha256,
                contentSha256: cand.contentSha256,
              });
            } else if (row.status === 'skipped_duplicate' || row.status === 'rejected_size') {
              storageCleanupBuffer.push(cand.storagePath);
              patches.set(cand.item.id, {
                status: row.status,
                reason: row.reason || 'Already uploaded',
              });
            } else {
              storageCleanupBuffer.push(cand.storagePath);
              releaseFingerprintsFor(cand);
              recordFailureBurst();
              patches.set(cand.item.id, {
                status: 'failed',
                reason: formatUploadFailureReason(row.reason || 'Database insert failed'),
              });
            }
          }
          updateItemsBatch(patches);
          return;
        }

        const patches = new Map<string, Partial<QueueItem>>();
        const errReason = formatUploadFailureReason(rpcError?.message || 'Batch database commit failed');
        recordFailureBurst(chunk.length);
        for (const cand of chunk) {
          storageCleanupBuffer.push(cand.storagePath);
          releaseFingerprintsFor(cand);
          patches.set(cand.item.id, { status: 'failed', reason: errReason });
        }
        updateItemsBatch(patches);
      };

      const finalizeBatchInEdge = async (chunk: FinalizeCandidate[]) => {
        if (chunk.length === 0 || !supabaseUrl || !accessToken) return;
        setFinalizingCount((c) => c + chunk.length);
        try {
          const res = await fetchWithNetworkRetry(
            `${supabaseUrl}/functions/v1/corpus-upload?action=finalize_serial_storage_batch`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                items: chunk.map((c) => ({
                  upload_id: c.uploadId,
                  batch_id: c.batchId,
                })),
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
          // Fallback to single finalize_serial_storage if batch endpoint unavailable
          if (res.status === 400 || res.status === 404) {
            await Promise.all(
              chunk.map(async (c) => {
                try {
                  const singleRes = await fetchWithNetworkRetry(
                    `${supabaseUrl}/functions/v1/corpus-upload?action=finalize_serial_storage`,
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
                    const p = (await singleRes.json()) as { ok?: boolean; storage_path?: string };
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
          if (!abortController.signal.aborted) {
            console.warn('Could not finalize serial storage batch immediately:', err);
          }
        } finally {
          setFinalizingCount((c) => Math.max(0, c - chunk.length));
        }
      };

      // Stage 1: Upload files to Storage in 12x parallel without blocking on DB
      const stageSingleItem = async (item: QueueItem) => {
        if (cancelRequestedRef.current) {
          updateItem(item.id, { status: 'cancelled', reason: 'Cancelled by user' });
          return;
        }

        const fileSha256 = resolvedHashes.get(item.id) ?? item.sha256 ?? null;
        const fileContentSha256 = resolvedContentHashes.get(item.id) ?? item.contentSha256 ?? null;
        const v21BatchId = resolvedV21BatchIds.get(item.id) ?? item.v21BatchId ?? null;
        const v21CaseIds = resolvedV21CaseIds.get(item.id) ?? item.v21CaseIds ?? [];
        const v21CaseRawHashes = resolvedCaseRawHashes.get(item.id) ?? item.v21CaseRawHashes ?? [];

        updateItem(item.id, {
          status: 'uploading',
          reason: undefined,
          sha256: fileSha256,
          contentSha256: fileContentSha256,
        });

        try {
          const uploadFile = memoryFiles.get(item.id) ?? item.file;
          const safeMimeType = normalizeZipMimeType(uploadFile.type);
          const batchId = crypto.randomUUID();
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
              60000,
              'Storage upload timed out'
            );
          };

          let { error: storageError } = await attemptStorageUpload(storagePath);

          if (
            !cancelRequestedRef.current &&
            storageError &&
            (storageError.message.toLowerCase().includes('already exists') ||
              (storageError as { statusCode?: string }).statusCode === '409')
          ) {
            storagePath = `${userId}/.staging_${batchId}_${Date.now()}.zip`;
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
            if (fileSha256) existingHashes.delete(fileSha256);
            if (fileContentSha256) existingContentHashes.delete(fileContentSha256);
            for (const h of v21CaseRawHashes) existingCaseRawHashes.delete(h);

            if (cancelRequestedRef.current) {
              updateItem(item.id, { status: 'cancelled', reason: 'Cancelled by user' });
              return;
            }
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
            recordFailureBurst();
            updateItem(item.id, { status: 'failed', reason });
            return;
          }

          if (cancelRequestedRef.current) {
            storageCleanupBuffer.push(storagePath);
            if (fileSha256) existingHashes.delete(fileSha256);
            if (fileContentSha256) existingContentHashes.delete(fileContentSha256);
            for (const h of v21CaseRawHashes) existingCaseRawHashes.delete(h);
            updateItem(item.id, { status: 'cancelled', reason: 'Cancelled by user' });
            return;
          }

          stagedForDb.push({
            item,
            batchId,
            storagePath,
            originalFilename: uploadFile.name,
            fileSizeBytes: uploadFile.size,
            mimeType: safeMimeType,
            sha256: fileSha256,
            contentSha256: fileContentSha256,
            v21BatchId,
            v21CaseIds,
            v21CaseRawHashes,
          });
        } catch (err) {
          if (fileSha256) existingHashes.delete(fileSha256);
          if (fileContentSha256) existingContentHashes.delete(fileContentSha256);
          for (const h of v21CaseRawHashes) existingCaseRawHashes.delete(h);
          if (cancelRequestedRef.current) {
            updateItem(item.id, { status: 'cancelled', reason: 'Cancelled by user' });
            return;
          }
          const rawUnexpectedMsg = err instanceof Error ? err.message : 'Unexpected upload error';
          recordFailureBurst();
          updateItem(item.id, {
            status: 'failed',
            reason: formatUploadFailureReason(rawUnexpectedMsg),
          });
        }
      };

      // Stage 2 loop: continuously flushes 25-row batches to Postgres while Stage 1 streams to Storage
      const runDbBatchLoop = async () => {
        while (!storageDone || stagedForDb.length > 0) {
          if (stagedForDb.length >= DB_COMMIT_BATCH_SIZE || (storageDone && stagedForDb.length > 0)) {
            const batch = stagedForDb.splice(0, DB_COMMIT_BATCH_SIZE);
            if (cancelRequestedRef.current) {
              const patches = new Map<string, Partial<QueueItem>>();
              for (const cand of batch) {
                storageCleanupBuffer.push(cand.storagePath);
                releaseFingerprintsFor(cand);
                patches.set(cand.item.id, { status: 'cancelled', reason: 'Cancelled by user' });
              }
              updateItemsBatch(patches);
            } else {
              await commitBatchToDb(batch);
            }
          } else {
            await new Promise((r) => setTimeout(r, 150));
          }
        }
      };

      // Stage 3 loop: continuously renames committed staging objects in 25-item Edge batches
      const finalizePromises: Promise<void>[] = [];
      const runFinalizeBatchLoop = async () => {
        while (!dbDone || finalizeBuffer.length > 0) {
          if (finalizeBuffer.length >= FINALIZE_BATCH_SIZE || (dbDone && finalizeBuffer.length > 0)) {
            const batch = finalizeBuffer.splice(0, FINALIZE_BATCH_SIZE);
            finalizePromises.push(runFinalize(() => finalizeBatchInEdge(batch)));
          } else {
            await new Promise((r) => setTimeout(r, 180));
          }
        }
        await Promise.all(finalizePromises);
      };

      let cursor = 0;
      const workerCount = Math.min(STORAGE_UPLOAD_CONCURRENCY, uploadableItems.length);
      const storageWorkersPromise = Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (cursor < uploadableItems.length) {
            if (cancelRequestedRef.current) break;
            const nextItem = uploadableItems[cursor++];
            if (nextItem) {
              await stageSingleItem(nextItem);
            }
          }
        })
      ).finally(() => {
        storageDone = true;
      });

      const dbLoopPromise = runDbBatchLoop().finally(() => {
        dbDone = true;
      });
      const finalizeLoopPromise = runFinalizeBatchLoop();

      await Promise.all([storageWorkersPromise, dbLoopPromise, finalizeLoopPromise]);

      if (storageCleanupBuffer.length > 0) {
        await cleanupStorageObjects(storageCleanupBuffer.splice(0));
      }

      if (cancelRequestedRef.current) {
        setQueue((prev) =>
          prev.map((item) =>
            item.status === 'queued'
              ? { ...item, status: 'cancelled', reason: 'Cancelled by user' }
              : item
          )
        );
      }

      if (anyUploaded && onUploadSuccess) {
        onUploadSuccess();
      }
      setBatchCompleted(true);
    } catch (err) {
      console.error('Bulk upload error:', err);
      setGlobalError(err instanceof Error ? err.message : 'Bulk upload failed unexpectedly.');
    } finally {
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
    runBatch(runnable);
  };

  const handleRetryFailed = () => {
    if (!user || isUploading) return;
    const retryableItems = queue.filter(
      (item) => item.status === 'failed' || item.status === 'cancelled'
    );
    if (retryableItems.length === 0) return;

    const resetItems = retryableItems.map((item) => ({
      ...item,
      status: 'queued' as const,
      reason: undefined,
    }));

    setQueue((prev) =>
      prev.map((item) =>
        item.status === 'failed' || item.status === 'cancelled'
          ? { ...item, status: 'queued', reason: undefined }
          : item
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
    let cancelled = 0;
    let failed = 0;

    for (const item of queue) {
      if (item.status === 'queued') queued++;
      else if (item.status === 'uploading') uploading++;
      else if (item.status === 'uploaded') uploaded++;
      else if (item.status === 'skipped_duplicate') skipped++;
      else if (item.status === 'rejected_size') rejected++;
      else if (item.status === 'cancelled') cancelled++;
      else if (item.status === 'failed') failed++;
    }

    const total = queue.length;
    const processed = uploaded + skipped + rejected + cancelled + failed;
    const percent = total > 0 ? Math.round((processed / total) * 100) : 0;

    return {
      total,
      queued,
      uploading,
      uploaded,
      skipped,
      rejected,
      cancelled,
      failed,
      processed,
      percent,
    };
  }, [queue]);

  // Auto-reset temporary batch queue UI only when every processed item succeeded cleanly
  useEffect(() => {
    if (!batchCompleted || isUploading || queue.length === 0) {
      return;
    }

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
      setQueue((prev) => prev.filter((item) => item.status === 'failed' || item.status === 'cancelled'));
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
    counts.failed,
    counts.cancelled,
    counts.skipped,
    counts.rejected,
    cancelAutoReset,
  ]);

  const filteredQueue = useMemo(() => {
    if (queueFilter === 'all') return queue;
    if (queueFilter === 'uploaded') return queue.filter((i) => i.status === 'uploaded');
    if (queueFilter === 'skipped')
      return queue.filter(
        (i) => i.status === 'skipped_duplicate' || i.status === 'rejected_size'
      );
    return queue.filter((i) => i.status === 'failed' || i.status === 'cancelled');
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
            Rejected (Duplicate)
          </span>
        );
      case 'rejected_size':
        return (
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-medium bg-white text-zinc-700 border border-zinc-300 whitespace-nowrap shrink-0">
            Rejected (&gt;5 MB)
          </span>
        );
      case 'cancelled':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-medium bg-zinc-100 text-zinc-700 border border-zinc-300 whitespace-nowrap shrink-0">
            <Ban className="w-3 h-3 text-zinc-600 shrink-0" />
            <span>Cancelled</span>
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
            .ZIP ONLY • r12.1-zip/1 • 10–100 CASES • MAX 5 MB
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
                  Rejected (&gt;5 MB): {counts.rejected}
                </span>
                {counts.cancelled > 0 && (
                  <span className="px-2.5 py-1 rounded-md bg-zinc-100 border border-zinc-300 text-zinc-800 font-medium">
                    Cancelled: {counts.cancelled}
                  </span>
                )}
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

                {(counts.failed > 0 || counts.cancelled > 0) && !isUploading && (
                  <button
                    type="button"
                    onClick={handleRetryFailed}
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-black hover:bg-zinc-100 border border-black transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>
                      {counts.failed > 0 && counts.cancelled > 0
                        ? `Retry Failed & Cancelled (${counts.failed + counts.cancelled})`
                        : counts.failed > 0
                          ? `Retry Failed (${counts.failed})`
                          : `Retry Cancelled (${counts.cancelled})`}
                    </span>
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

                {isUploading && (
                  <button
                    type="button"
                    onClick={handleCancelUpload}
                    disabled={isCancelling}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-red-50 text-red-700 hover:bg-red-100 border border-red-300 transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
                  >
                    <Ban className="w-3.5 h-3.5 shrink-0" />
                    <span>{isCancelling ? 'Cancelling...' : 'Cancel Upload'}</span>
                  </button>
                )}

                {(counts.queued > 0 || isUploading) && (
                  <button
                    type="button"
                    onClick={handleStartUpload}
                    disabled={isUploading || isCheckingDuplicates}
                    className={`relative overflow-hidden inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                      isUploading || isCheckingDuplicates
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
                          {isCheckingDuplicates
                            ? 'Checking duplicates...'
                            : counts.uploading > 0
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
                    ) : isCheckingDuplicates ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Checking duplicates...</span>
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

                {queue.length > 0 && !isUploading && (
                  <button
                    type="button"
                    onClick={clearAllQueue}
                    className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-zinc-600 hover:text-black border border-zinc-200 transition-colors whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Clear All</span>
                  </button>
                )}
              </div>
            </div>

            {isUploading && consecutiveFailureBurst >= CONSECUTIVE_FAILURE_WARNING_THRESHOLD && counts.queued > 0 && !isCancelling && (
              <div className="p-3 rounded-lg bg-red-50/90 border border-red-200 text-red-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-700 mt-0.5" />
                  <span>
                    {consecutiveFailureBurst} consecutive uploads failed. You can cancel the remaining{' '}
                    <strong className="font-mono">{counts.queued}</strong> queued file(s) now instead of waiting.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCancelUpload}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Cancel Remaining ({counts.queued})</span>
                </button>
              </div>
            )}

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
                  {
                    id: 'failed',
                    label:
                      counts.cancelled > 0
                        ? `Failed/Cancelled (${counts.failed + counts.cancelled})`
                        : `Failed (${counts.failed})`,
                  },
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
