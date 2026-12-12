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

  return (
    <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold text-black tracking-tight sm:whitespace-nowrap">
            {effectiveViewScope === 'trash'
              ? 'Trash — Trashed Corpus Archives'
              : canManageTraining && effectiveViewScope === 'quality_check'
                ? 'Quality Check — Audit & Fix Queue'
                : canManageTraining && effectiveViewScope === 'training'
                  ? 'Training Queue — Ready for Model Training'
                  : canManageTraining
                    ? 'Corpus Archives — Admin Oversight'
                    : 'My Upload History'}
          </h2>
          <span className="text-[10px] px-2 py-0.5 rounded font-mono font-bold tabular-nums bg-zinc-100 text-zinc-800 border border-zinc-200 shrink-0 whitespace-nowrap">
            {filteredTotal.toLocaleString()} {filteredTotal === 1 ? 'archive' : 'archives'}
          </span>
        </div>
        {headerSubtitle ? (
          <p className="text-xs text-zinc-600 mt-1 min-h-[18px]">{headerSubtitle}</p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
        <button
          type="button"
          onClick={onManualRefresh}
          disabled={loading || isRefreshing}
          className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-zinc-300 hover:border-zinc-500 bg-white text-zinc-700 hover:text-black transition-colors disabled:opacity-50 shrink-0"
          title={isRefreshing ? 'Syncing latest archives...' : 'Refresh uploads'}
          aria-label="Refresh uploads"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loading || isRefreshing ? 'animate-spin text-black' : ''}`}
          />
        </button>

        {scopeTabsSlot}

        {downloadAllProgress ? (
          <>
            <button
              type="button"
              disabled
              className="inline-flex items-center space-x-1.5 h-8 px-3 rounded-lg bg-black text-white text-xs font-semibold opacity-90 whitespace-nowrap shrink-0"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
              <span>Download All</span>
            </button>
            <button
              type="button"
              onClick={onCancelDownloadAll}
              className="inline-flex items-center space-x-1 h-8 px-2.5 rounded-lg border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-xs font-medium text-black transition-colors whitespace-nowrap shrink-0"
              title="Cancel bulk download"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onDownloadAll}
            disabled={loading || filteredTotal === 0}
            className="inline-flex items-center space-x-1.5 h-8 px-3 rounded-lg bg-black hover:bg-zinc-800 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            title="Bundle and download all listed corpus ZIPs in one .zip archive"
          >
            <Download className="w-3.5 h-3.5 text-white shrink-0" />
            <span>Download All</span>
          </button>
        )}
      </div>
    </div>
  );
};
