import React, { useMemo } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  FileArchive,
  Loader2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatBytes, supabase } from '../lib/supabase';
import {
  createConcurrencyLimiter,
  prepareBatchQueueSnapshots,
  snapshotZipFileToMemory,
} from '../lib/uploadDedupe';
import { formatSerialArchiveFilename } from '../features/uploads/uploadZone.model';
import { MAX_CORPUS_ZIP_BYTES, MIN_CORPUS_ZIP_BYTES } from '../features/uploads/uploads.constants';
import { CORPUS_SIZE_RANGE_LABEL } from '../features/uploads/uploadSize.model';
import { useUploadQueue } from '../features/uploads/useUploadQueue';
import type { QueueItem } from '../features/uploads/uploadZone.types';
import { UploadDropArea } from '../features/uploads/components/UploadZone/UploadDropArea';
import { UploadProgressCard } from '../features/uploads/components/UploadZone/UploadProgressCard';
import { CheckerNotice } from '../features/uploads/components/UploadZone/CheckerNotice';
import { ReplayWarning } from '../features/uploads/components/UploadZone/ReplayWarning';
import { RefusedProblems } from '../features/uploads/components/UploadZone/RefusedProblems';

// Serialize Postgres DB commits cleanly in 20-row batch transactions while pipelining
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

interface UploadZoneProps {
  onUploadSuccess?: () => void;
}

export const UploadZone: React.FC<UploadZoneProps> = ({ onUploadSuccess }) => {
  const { user } = useAuth();

  const queueConfig = useMemo(
    () => ({
      minFileSizeBytes: MIN_CORPUS_ZIP_BYTES,
      maxFileSizeBytes: MAX_CORPUS_ZIP_BYTES,
      storageUploadConcurrency: STORAGE_UPLOAD_CONCURRENCY,
      finalizeConcurrency: FINALIZE_CONCURRENCY,
      dbCommitBatchSize: DB_COMMIT_BATCH_SIZE,
      finalizeBatchSize: FINALIZE_BATCH_SIZE,
      duplicateCheckChunkSize: DUPLICATE_CHECK_CHUNK_SIZE,
      consecutiveFailureWarningThreshold: CONSECUTIVE_FAILURE_WARNING_THRESHOLD,
      defaultDatasetName: DEFAULT_DATASET_NAME,
      defaultModelVersion: DEFAULT_MODEL_VERSION,
      submitRpcName: 'submit_corpus_uploads_batch',
      duplicateCheckRpcName: 'check_corpus_duplicates_batch',
      contentHashField: 'content_sha256',
      finalizeBatchAction: 'finalize_serial_storage_batch',
      finalizeSingleAction: 'finalize_serial_storage',
      stagingPrefix: '.staging_',
      dbInsertLimiter: createConcurrencyLimiter(CONCURRENCY_LIMIT),
      snapshotFile: snapshotZipFileToMemory,
      prepareSnapshots: prepareBatchQueueSnapshots,
      ensureAccessToken: async () => {
        let { data: sessionCheck, error: sessionCheckErr } = await supabase.auth.getSession();
        if (sessionCheckErr || !sessionCheck?.session?.access_token) {
          const refreshed = await supabase.auth.refreshSession().catch(() => null);
          if (refreshed?.data?.session?.access_token) {
            sessionCheck = { session: refreshed.data.session };
            sessionCheckErr = null;
          }
        }
        if (sessionCheckErr || !sessionCheck?.session?.access_token) {
          return {
            error:
              'Your login session expired or could not be refreshed. Please sign out and sign back in (if your device clock is ahead/behind, enable automatic time), then retry.',
          };
        }
        return {
          userId: sessionCheck.session.user?.id || user?.id || '',
          accessToken: sessionCheck.session.access_token,
        };
      },
    }),
    [user?.id]
  );

  const {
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
  } = useUploadQueue({ onUploadSuccess, config: queueConfig });

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const files = e.target.files ? Array.from(e.target.files) : [];
    inputEl.value = '';
    if (files.length > 0) {
      await addFilesToQueue(files);
    }
  };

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
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-semibold bg-ink text-white border border-black shadow-[0_1px_2px_rgba(0,0,0,0.08)] whitespace-nowrap shrink-0 animate-[uploadBadgePop_220ms_ease-out]">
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
            {item.reason?.startsWith('Templated cases') ? 'Rejected (Templated)' : 'Rejected (Duplicate)'}
          </span>
        );
      case 'rejected_size':
        return (
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-medium bg-white text-zinc-700 border border-zinc-300 whitespace-nowrap shrink-0">
            Rejected (Size)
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
            .ZIP ONLY • r12.1-zip/1 • 10–100 CASES • {CORPUS_SIZE_RANGE_LABEL}
          </span>
        </h2>
        <p className="text-xs text-zinc-600 mt-1.5 font-sans">
          Drop one or hundreds of <code className="text-black font-mono bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded">.zip</code> corpus archives at once. Processed rapidly across {STORAGE_UPLOAD_CONCURRENCY} parallel upload streams. Each ZIP must be {CORPUS_SIZE_RANGE_LABEL}: about 60 cases with their full real source pages.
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
          <button type="button" aria-label="Close this message" onClick={() => setGlobalError(null)} className="text-zinc-500 hover:text-black">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <UploadDropArea
        fileInputRef={fileInputRef}
        hasItems={queue.length > 0}
        isDragging={isDragging}
        isUploading={isUploading}
        subtitle="or click to select multiple files"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onFileInputChange={handleFileInputChange}
      />

      {queue.length > 0 && (
        <div className="mt-6 space-y-4">
          <UploadProgressCard
            counts={counts}
            queueLength={queue.length}
            isUploading={isUploading}
            isCancelling={isCancelling}
            isCheckingDuplicates={isCheckingDuplicates}
            prepProgress={prepProgress}
            finalizingCount={finalizingCount}
            consecutiveFailureBurst={consecutiveFailureBurst}
            failureWarningThreshold={CONSECUTIVE_FAILURE_WARNING_THRESHOLD}
            storageUploadConcurrency={STORAGE_UPLOAD_CONCURRENCY}
            darkShimmerClass="upload-shimmer-dark"
            cancelLabel="Cancel Upload"
            cancelRemainingPrefix="Cancel Remaining"
            onAddFiles={() => fileInputRef.current?.click()}
            onRetryFailed={handleRetryFailed}
            onClearCompleted={clearCompleted}
            onCancelUpload={handleCancelUpload}
            onStartUpload={handleStartUpload}
            onClearAll={clearAllQueue}
          />

          <CheckerNotice queue={queue} />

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
                      ? 'relative overflow-hidden bg-paper upload-shimmer-light'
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
                      <RefusedProblems item={item} />
                      <ReplayWarning item={item} />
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
