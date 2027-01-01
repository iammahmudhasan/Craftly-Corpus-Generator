import React from 'react';
import { AlertCircle, CheckCircle2, Loader2, Trash2, X } from 'lucide-react';
import type { ChunkedDeleteProgress } from '../../../../lib/bulkDelete';
import { BUCKET_NAME } from '../../../../lib/supabase';
import { formatBulkProgressLabel, type BulkActionMode } from '../../uploadsBulk.types';
import { ModalBox } from '../../../../components/ModalBox';

export const DownloadAllProgressBanner: React.FC<{
  done: number;
  total: number;
}> = ({ done, total }) => (
  <div className="mb-4 p-3 rounded-lg bg-paper border border-zinc-200 space-y-1.5">
    <div className="flex items-center justify-between text-[11px] font-mono text-zinc-700">
      <span>Downloading &amp; bundling {total} corpus ZIPs into a single archive...</span>
      <span className="font-bold text-black">
        {done}/{total} ({Math.round((done / Math.max(total, 1)) * 100)}%)
      </span>
    </div>
    <div className="w-full h-1.5 rounded-full bg-zinc-200 overflow-hidden">
      <div
        className="h-full bg-black transition-all duration-150"
        style={{ width: `${Math.round((done / Math.max(total, 1)) * 100)}%` }}
      />
    </div>
  </div>
);

export const BulkProgressBanner: React.FC<{
  deleteProgress: ChunkedDeleteProgress;
  bulkActionMode: BulkActionMode;
  isCancellingDelete: boolean;
  onCancelBulkDelete: () => void;
}> = ({ deleteProgress, bulkActionMode, isCancellingDelete, onCancelBulkDelete }) => (
  <div className="mb-4 p-3 rounded-lg bg-paper border border-zinc-300 space-y-1.5">
    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-700">
      <span className="flex items-center space-x-2">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-black" />
        <span>
          {formatBulkProgressLabel(
            bulkActionMode,
            deleteProgress.processed,
            deleteProgress.total,
            isCancellingDelete
          )}
        </span>
      </span>
      <div className="flex items-center gap-3">
        <span className="font-bold text-black">
          {bulkActionMode === 'delete'
            ? `Storage: ${deleteProgress.storageDeletedCount} • DB: ${deleteProgress.dbDeletedCount}`
            : `Updated: ${deleteProgress.dbDeletedCount}`}
          {deleteProgress.failedCount > 0 ? ` • Failed: ${deleteProgress.failedCount}` : ''}
        </span>
        <button
          type="button"
          onClick={onCancelBulkDelete}
          disabled={isCancellingDelete}
          className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md border border-zinc-300 hover:border-black bg-white hover:bg-zinc-100 text-xs font-sans font-medium text-zinc-800 hover:text-black transition-colors disabled:opacity-50"
        >
          <X className="w-3 h-3" />
          <span>{isCancellingDelete ? 'Cancelling...' : 'Cancel'}</span>
        </button>
      </div>
    </div>
    <div className="w-full h-1.5 rounded-full bg-zinc-200 overflow-hidden">
      <div
        className="h-full bg-black transition-all duration-150"
        style={{
          width: `${Math.round((deleteProgress.processed / Math.max(deleteProgress.total, 1)) * 100)}%`,
        }}
      />
    </div>
  </div>
);

export const StatusAlertBanners: React.FC<{
  deleteSuccessMessage: string | null;
  errorMessage: string | null;
  isRefreshing: boolean;
  onDismissSuccess: () => void;
  onManualRefresh: () => void;
  onDismissError: () => void;
}> = ({
  deleteSuccessMessage,
  errorMessage,
  isRefreshing,
  onDismissSuccess,
  onManualRefresh,
  onDismissError,
}) => (
  <>
    {deleteSuccessMessage && (
      <div className="mb-4 p-3 rounded-lg bg-zinc-50 border border-zinc-300 text-black text-xs flex items-center justify-between gap-2">
        <div className="flex items-center space-x-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-black" />
          <span>{deleteSuccessMessage}</span>
        </div>
        <button
          type="button"
          onClick={onDismissSuccess}
          className="text-zinc-500 hover:text-black"
          aria-label="Dismiss delete summary"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    )}

    {errorMessage && (
      <div className="mb-4 p-3 rounded-xl bg-paper border border-zinc-200 text-black text-xs flex items-center justify-between gap-3">
        <div className="flex items-center space-x-2 min-w-0">
          <AlertCircle className="w-4 h-4 shrink-0 text-black" />
          <span className="truncate sm:whitespace-normal">{errorMessage}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onManualRefresh}
            disabled={isRefreshing}
            className="px-2.5 py-1 rounded-md border border-zinc-300 hover:border-black bg-white text-[11px] font-semibold text-black transition-colors cursor-pointer disabled:opacity-50"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={onDismissError}
            className="text-zinc-500 hover:text-black cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    )}
  </>
);

export const PermanentDeleteModal: React.FC<{
  pendingPermanentDeleteIds: string[];
  selectedContributorBreakdown: Array<{ label: string; count: number }>;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ pendingPermanentDeleteIds, selectedContributorBreakdown, onCancel, onConfirm }) => (
  <ModalBox
    className="fixed inset-0 z-50 bg-shade/40 backdrop-blur-[1px] flex items-center justify-center p-4"
    onEscape={onCancel}
    aria-labelledby="confirm-bulk-delete-title"
  >
    <div className="w-full max-w-md rounded-xl bg-white border border-zinc-300 shadow-xl p-6 space-y-4">
      <div className="flex items-start space-x-3">
        <div className="p-2 rounded-lg bg-red-50 border border-red-200 text-red-700 shrink-0">
          <Trash2 className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h3 id="confirm-bulk-delete-title" className="text-base font-bold text-black">
            Permanently Delete {pendingPermanentDeleteIds.length} Archive
            {pendingPermanentDeleteIds.length === 1 ? '' : 's'}?
          </h3>
          <p className="text-xs text-zinc-600 mt-1 leading-relaxed">
            This will permanently remove the selected{' '}
            <code className="font-mono text-black bg-zinc-100 px-1 rounded">.zip</code> files from{' '}
            <strong className="text-black">Supabase Storage</strong> (
            <code className="font-mono text-black">{BUCKET_NAME}</code>) AND delete their rows from
            the <strong className="text-black">Database</strong> (including linked index batches and
            cases). This cannot be undone.
          </p>
        </div>
      </div>

      {selectedContributorBreakdown.length > 0 && (
        <div className="p-3 rounded-lg bg-paper border border-zinc-200 text-xs space-y-1.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Selected Scope
          </div>
          <div className="space-y-1 max-h-28 overflow-y-auto">
            {selectedContributorBreakdown.map((item) => (
              <div key={item.label} className="flex items-center justify-between text-zinc-800">
                <span className="truncate pr-2">{item.label}</span>
                <span className="font-mono font-semibold text-black shrink-0">
                  {item.count} {item.count === 1 ? 'file' : 'files'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200">
        <button
          type="button"
          onClick={onCancel}
          className="px-3.5 py-2 rounded-lg border border-zinc-300 hover:border-black bg-white text-xs font-medium text-zinc-800 hover:text-black transition-colors"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shadow-xs transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5 text-white" />
          <span>Delete {pendingPermanentDeleteIds.length} Permanently</span>
        </button>
      </div>
    </div>
  </ModalBox>
);
