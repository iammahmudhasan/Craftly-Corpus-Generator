import React from 'react';
import { Download, Loader2, RefreshCw, X } from 'lucide-react';
import type { UploadViewScope } from '../../../../lib/bulkDelete';

export interface UploadsHeaderBarProps {
  effectiveViewScope: UploadViewScope;
  canManageTraining: boolean;
  filteredTotal: number;
  loading: boolean;
  isRefreshing: boolean;
  downloadAllProgress: { done: number; total: number } | null;
  scopeTabsSlot: React.ReactNode;
  onManualRefresh: () => void;
  onCancelDownloadAll: () => void;
  onDownloadAll: () => void;
}

export const UploadsHeaderBar: React.FC<UploadsHeaderBarProps> = ({
  effectiveViewScope,
  canManageTraining,
  filteredTotal,
  loading,
  isRefreshing,
  downloadAllProgress,
  scopeTabsSlot,
  onManualRefresh,
  onCancelDownloadAll,
  onDownloadAll,
}) => {
  const headerSubtitle =
    effectiveViewScope === 'trash'
      ? 'Archives in Trash are excluded from active training & CLI sync. Download any .zip to inspect, Restore, or Delete Permanently.'
      : canManageTraining && effectiveViewScope === 'quality_check'
        ? 'Archives staged for quality inspection, comparison, and fixes via UI or Quality Check API. Send audited archives directly to Training or Move to Active.'
        : canManageTraining && effectiveViewScope === 'training'
          ? 'Curated corpus archives explicitly queued for model training. CLI & Training API sync pulls exclusively from this queue.'
          : canManageTraining
            ? null
            : 'All archives you uploaded to Supabase Storage with cryptographic batch IDs.';

  const busy = loading || isRefreshing;
  const iconBtn =
    'inline-flex items-center justify-center h-9 w-9 sm:h-8 sm:w-8 rounded-lg border border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400 hover:text-black transition-colors disabled:opacity-50 shrink-0 cursor-pointer';

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-bold text-black tracking-tight">
            {effectiveViewScope === 'trash'
              ? 'Trash'
              : canManageTraining && effectiveViewScope === 'quality_check'
                ? 'Quality Check'
                : canManageTraining && effectiveViewScope === 'training'
                  ? 'Training Queue'
                  : canManageTraining
                    ? 'Corpus Archives'
                    : 'My Upload History'}
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 tabular-nums">
            {filteredTotal.toLocaleString()} {filteredTotal === 1 ? 'archive' : 'archives'}
            {canManageTraining && effectiveViewScope === 'active' ? ' · Admin oversight' : ''}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onManualRefresh}
            disabled={busy}
            className={iconBtn}
            title={isRefreshing ? 'Syncing latest archives...' : 'Refresh uploads'}
            aria-label="Refresh uploads"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin text-black' : ''}`} />
          </button>
          {downloadAllProgress ? (
            <button
              type="button"
              onClick={onCancelDownloadAll}
              className="inline-flex items-center gap-1.5 h-9 sm:h-8 px-3 rounded-lg border border-zinc-300 bg-white text-xs font-semibold text-black hover:border-black transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Cancel bulk download"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span className="tabular-nums">
                {downloadAllProgress.done}/{downloadAllProgress.total}
              </span>
              <X className="w-3.5 h-3.5 text-zinc-500" aria-label="Cancel" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onDownloadAll}
              disabled={loading || filteredTotal === 0}
              className="inline-flex items-center justify-center gap-1.5 h-9 w-9 sm:h-8 sm:w-auto sm:px-3 rounded-lg bg-black hover:bg-zinc-800 text-white text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              title="Bundle and download all listed corpus ZIPs in one .zip archive"
              aria-label="Download all"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Download all</span>
            </button>
          )}
        </div>
      </div>

      {headerSubtitle ? <p className="text-xs leading-relaxed text-zinc-500">{headerSubtitle}</p> : null}

      {scopeTabsSlot ? (
        <div className="-mx-1 overflow-x-auto px-1 no-scrollbar">{scopeTabsSlot}</div>
      ) : null}
    </div>
  );
};
