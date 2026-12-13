import React from 'react';
import {
  AlertCircle,
  ArrowRight,
  Ban,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { QueueCounts } from '../../uploadZone.types';

interface UploadProgressCardProps {
  counts: QueueCounts;
  queueLength: number;
  isUploading: boolean;
  isCancelling: boolean;
  isCheckingDuplicates: boolean;
  prepProgress?: { done: number; total: number } | null;
  finalizingCount: number;
  consecutiveFailureBurst: number;
  failureWarningThreshold: number;
  storageUploadConcurrency: number;
  darkShimmerClass?: string;
  cancelLabel?: string;
  cancelRemainingPrefix?: string;
  onAddFiles: () => void;
  onRetryFailed: () => void;
  onClearCompleted: () => void;
  onCancelUpload: () => void;
  onStartUpload: () => void;
  onClearAll: () => void;
}

/** Queue counters bar, batch action controls, burst alert, and progress track. */
export const UploadProgressCard: React.FC<UploadProgressCardProps> = ({
  counts,
  queueLength,
  isUploading,
  isCancelling,
  isCheckingDuplicates,
  prepProgress,
  finalizingCount,
  consecutiveFailureBurst,
  failureWarningThreshold,
  storageUploadConcurrency,
  darkShimmerClass = 'upload-shimmer-dark',
  cancelLabel = 'Cancel',
  cancelRemainingPrefix = 'Cancel Remaining',
  onAddFiles,
  onRetryFailed,
  onClearCompleted,
  onCancelUpload,
  onStartUpload,
  onClearAll,
}) => (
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
            onClick={onAddFiles}
            className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-black hover:bg-zinc-50 border border-zinc-300 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Files</span>
          </button>
        )}

        {(counts.failed > 0 || counts.cancelled > 0) && !isUploading && (
          <button
            type="button"
            onClick={onRetryFailed}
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
            onClick={onClearCompleted}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-zinc-700 hover:text-black hover:bg-zinc-50 border border-zinc-300 transition-colors whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear Completed</span>
          </button>
        )}

        {isUploading && (
          <button
            type="button"
            onClick={onCancelUpload}
            disabled={isCancelling}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-red-50 text-red-700 hover:bg-red-100 border border-red-300 transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
          >
            <Ban className="w-3.5 h-3.5 shrink-0" />
            <span>{isCancelling ? 'Cancelling...' : cancelLabel}</span>
          </button>
        )}

        {(counts.queued > 0 || isUploading) && (
          <button
            type="button"
            onClick={onStartUpload}
            disabled={isUploading || isCheckingDuplicates}
            className={`relative overflow-hidden inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
              isUploading || isCheckingDuplicates
                ? `bg-[#09090B] text-white border border-black shadow-sm cursor-wait ${darkShimmerClass}`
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
                <span>
                  {prepProgress
                    ? `Preparing (${prepProgress.done}/${prepProgress.total})...`
                    : 'Checking duplicates...'}
                </span>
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

        {queueLength > 0 && !isUploading && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-zinc-600 hover:text-black border border-zinc-200 transition-colors whitespace-nowrap"
          >
            <X className="w-3.5 h-3.5" />
            <span>Clear All</span>
          </button>
        )}
      </div>
    </div>

    {isUploading &&
      consecutiveFailureBurst >= failureWarningThreshold &&
      counts.queued > 0 &&
      !isCancelling && (
        <div className="p-3 rounded-lg bg-red-50/90 border border-red-200 text-red-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-700 mt-0.5" />
            <span>
              {consecutiveFailureBurst} consecutive uploads failed. You can cancel the
              remaining <strong className="font-mono">{counts.queued}</strong> queued file(s)
              now instead of waiting.
            </span>
          </div>
          <button
            type="button"
            onClick={onCancelUpload}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Ban className="w-3.5 h-3.5" />
            <span>{cancelRemainingPrefix} ({counts.queued})</span>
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
                : `Uploading across ${storageUploadConcurrency} parallel streams...`
              : isCheckingDuplicates && prepProgress
                ? `Preparing & validating selected files (${prepProgress.done} / ${prepProgress.total})...`
                : isCheckingDuplicates
                  ? 'Checking server duplicates...'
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
            isUploading ? darkShimmerClass : ''
          }`}
          style={{ width: `${counts.percent}%` }}
        />
      </div>
    </div>
  </div>
);
