import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  RefreshCw,
} from 'lucide-react';
import { useUploadDiagnosticsController } from '../useUploadDiagnosticsController';
import type { UploadDiagnosticStatus } from '../uploadDiagnostics.types';

interface UploadDiagnosticsCardProps {
  isAdmin: boolean;
  userId: string | null;
  refreshTrigger?: number;
}

const FILTER_TABS: Array<{ key: UploadDiagnosticStatus | 'all'; label: string }> = [
  { key: 'open', label: 'Open' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'all', label: 'All' },
];

export const UploadDiagnosticsCard: React.FC<UploadDiagnosticsCardProps> = ({
  isAdmin,
  userId,
  refreshTrigger,
}) => {
  const {
    rows,
    openCount,
    statusFilter,
    setStatusFilter,
    loading,
    error,
    updatingId,
    copiedId,
    reload,
    handleSetStatus,
    handleCopyDiagnosis,
  } = useUploadDiagnosticsController({ isAdmin, userId, refreshTrigger });

  const [expanded, setExpanded] = useState(false);
  const [expandedSamplesId, setExpandedSamplesId] = useState<string | null>(null);

  useEffect(() => {
    if (openCount > 0) setExpanded(true);
  }, [openCount]);

  if (!isAdmin) return null;

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden">
      <div className="px-5 py-4 border-b border-zinc-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-8 w-8 rounded-xl bg-zinc-100 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4 text-black" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-black">Live Upload Failure Diagnostics</h3>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-black text-white">
                {openCount} Open
              </span>
            </div>
            <p className="text-xs text-zinc-500 mt-0.5 truncate">
              Auto-captured web, CLI, and server upload rejections — grouped by root cause for fast fixes.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void reload()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-100 text-xs font-semibold text-black hover:bg-zinc-200"
          >
            {expanded ? 'Hide' : 'Show'}
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="inline-flex rounded-xl border border-zinc-200 p-0.5 bg-zinc-50">
              {FILTER_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    statusFilter === tab.key
                      ? 'bg-black text-white'
                      : 'text-zinc-600 hover:text-black'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <span className="text-xs text-zinc-400 tabular-nums">
              Showing {rows.length} grouped {statusFilter === 'all' ? '' : `${statusFilter} `}failure(s)
            </span>
          </div>

          {error && (
            <div className="rounded-xl border border-zinc-300 bg-zinc-50 px-3.5 py-2.5 text-xs text-zinc-800">
              {error}
            </div>
          )}

          {!loading && rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-200 py-8 text-center text-xs text-zinc-500">
              No {statusFilter === 'all' ? '' : `${statusFilter} `}upload failures captured.
            </div>
          ) : (
            <div className="space-y-3">
              {rows.map((row) => {
                const samplesOpen = expandedSamplesId === row.id;
                const isBusy = updatingId === row.id;
                const isCopied = copiedId === row.id;

                return (
                  <div
                    key={row.id}
                    className="rounded-xl border border-zinc-200 bg-[#FAFAFA] p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="font-bold text-black">{row.contributor_name}</span>
                        <span className="px-2 py-0.5 rounded-full bg-zinc-200 text-zinc-800 font-mono uppercase text-[10px]">
                          {row.source}:{row.stage}
                        </span>
                        {row.error_code && (
                          <span className="px-2 py-0.5 rounded-full border border-zinc-300 bg-white text-zinc-700 font-mono text-[10px]">
                            {row.error_code}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-full bg-black text-white font-semibold text-[10px] tabular-nums">
                          {row.failed_count} file(s) • {row.occurrence_count}x
                        </span>
                        <span className="text-zinc-400">
                          {new Date(row.last_seen_at).toLocaleString()}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyDiagnosis(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white text-[11px] font-semibold text-zinc-800 hover:bg-zinc-100"
                        >
                          {isCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {isCopied ? 'Copied' : 'Copy Diagnosis'}
                        </button>
                        {row.status === 'open' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSetStatus(row.id, 'resolved')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black text-white text-[11px] font-semibold hover:bg-zinc-800 disabled:opacity-50"
                          >
                            <Check className="w-3 h-3" />
                            Mark Resolved
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSetStatus(row.id, 'open')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-300 bg-white text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100 disabled:opacity-50"
                          >
                            <Archive className="w-3 h-3" />
                            Reopen
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-[11px] text-zinc-900 break-words">
                      {row.error_message}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                      <div className="flex flex-wrap items-center gap-3 font-mono">
                        <span>file: {row.file_name}</span>
                        {row.batch_id && <span>batch: {row.batch_id}</span>}
                        {row.case_id && <span>case: {row.case_id}</span>}
                      </div>
                      {Array.isArray(row.sample_items) && row.sample_items.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedSamplesId(samplesOpen ? null : row.id)}
                          className="text-black font-semibold hover:underline"
                        >
                          {samplesOpen
                            ? 'Hide sample files'
                            : `View ${row.sample_items.length} sample file(s)`}
                        </button>
                      )}
                    </div>

                    {samplesOpen && row.sample_items.length > 0 && (
                      <div className="rounded-lg border border-zinc-200 bg-white divide-y divide-zinc-100 text-[11px]">
                        {row.sample_items.map((sample, idx) => (
                          <div key={`${row.id}-sample-${idx}`} className="px-3 py-1.5 space-y-0.5">
                            <div className="font-mono text-zinc-700 flex flex-wrap gap-2">
                              <span className="font-semibold text-black">{sample.file_name}</span>
                              {sample.batch_id && <span>batch={sample.batch_id}</span>}
                              {sample.case_id && <span>case={sample.case_id}</span>}
                            </div>
                            <div className="text-zinc-600 break-words">{sample.reason}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
