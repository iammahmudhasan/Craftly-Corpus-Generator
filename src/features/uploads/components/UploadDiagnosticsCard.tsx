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

/** What corpus_check.py left in the refused ZIP (docs/decisions/0053). */
const CHECKER_LABEL: Record<string, string> = {
  passed: 'checker: passed',
  partial: 'short or old checker passed',
  failed: 'checker: problems left',
  changed: 'changed after the check',
  missing: 'checker not run',
};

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
    resolvingAll,
    copiedId,
    reload,
    handleSetStatus,
    handleResolveAllOpen,
    handleCopyDiagnosis,
  } = useUploadDiagnosticsController({ isAdmin, userId, refreshTrigger });

  const [expanded, setExpanded] = useState(false);
  const [expandedSamplesId, setExpandedSamplesId] = useState<string | null>(null);

  useEffect(() => {
    if (openCount > 0) setExpanded(true);
  }, [openCount]);

  if (!isAdmin) return null;

  return (
    <div className="rounded-2xl border border-zinc-200/90 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.03)] overflow-hidden">
      <div className="px-5 py-4 border-b border-zinc-100 bg-zinc-50/50 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-xl border border-zinc-200/80 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4 text-black" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold tracking-tight text-black">Live Upload Failure Diagnostics</h3>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide ${
                  openCount > 0 ? 'bg-black text-white' : 'bg-zinc-200/80 text-zinc-700'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${openCount > 0 ? 'bg-amber-400' : 'bg-emerald-500'}`}
                />
                {openCount} Open
              </span>
            </div>
            <p className="text-xs text-zinc-500 mt-0.5 truncate">
              Auto-captured web, CLI, and server upload rejections — grouped by root cause for fast fixes.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {statusFilter === 'open' && rows.filter((r) => r.status === 'open').length > 1 && (
            <button
              type="button"
              onClick={() => void handleResolveAllOpen()}
              disabled={resolvingAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-semibold text-zinc-800 hover:bg-zinc-50 hover:border-zinc-300 transition-colors disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5 text-emerald-600" />
              Resolve All
            </button>
          )}
          <button
            type="button"
            onClick={() => void reload()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-50 hover:border-zinc-300 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-900 text-xs font-semibold text-white hover:bg-black transition-colors"
          >
            {expanded ? 'Hide' : 'Show'}
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="inline-flex rounded-xl border border-zinc-200/90 p-0.5 bg-zinc-100/80">
              {FILTER_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    statusFilter === tab.key
                      ? 'bg-black text-white shadow-xs'
                      : 'text-zinc-600 hover:text-black'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] font-medium text-zinc-500 tabular-nums">
              Showing {rows.length} grouped {statusFilter === 'all' ? '' : `${statusFilter} `}failure(s)
            </span>
          </div>

          {error && (
            <div className="rounded-xl border border-zinc-300 bg-zinc-50 px-3.5 py-2.5 text-xs text-zinc-800">
              {error}
            </div>
          )}

          {!loading && rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-200 py-10 text-center text-xs text-zinc-500 bg-zinc-50/40">
              No {statusFilter === 'all' ? '' : `${statusFilter} `}upload failures captured.
            </div>
          ) : (
            <div
              key={statusFilter}
              className="max-h-[440px] sm:max-h-[520px] overflow-y-auto overscroll-contain rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-2.5 space-y-2.5 pr-2"
            >
              {rows.map((row) => {
                const samplesOpen = expandedSamplesId === row.id;
                const isBusy = updatingId === row.id;
                const isCopied = copiedId === row.id;
                const reasonParts = row.error_message
                  .split(' | ')
                  .map((s) => s.trim())
                  .filter(Boolean);

                return (
                  <div
                    key={row.id}
                    className="rounded-xl border border-zinc-200/90 bg-white p-3.5 space-y-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:border-zinc-300 transition-colors"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          className={`h-2 w-2 rounded-full shrink-0 ${
                            row.status === 'open' ? 'bg-amber-500' : 'bg-emerald-500'
                          }`}
                          title={row.status}
                        />
                        <span className="font-bold text-black">{row.contributor_name}</span>
                        <span className="px-2 py-0.5 rounded-md bg-zinc-100 border border-zinc-200/80 text-zinc-700 font-mono uppercase text-[10px]">
                          {row.source}:{row.stage}
                        </span>
                        {row.error_code && (
                          <span className="px-2 py-0.5 rounded-md border border-zinc-200 bg-zinc-50 text-zinc-700 font-mono text-[10px]">
                            {row.error_code}
                          </span>
                        )}
                        {typeof row.diagnostics?.checker === 'string' && (
                          <span className="px-2 py-0.5 rounded-md border border-zinc-200 bg-zinc-50 text-zinc-700 text-[10px]">
                            {CHECKER_LABEL[row.diagnostics.checker] ?? row.diagnostics.checker}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-full bg-black text-white font-semibold text-[10px] tabular-nums">
                          {row.failed_count} file(s) • {row.occurrence_count}x
                        </span>
                        {statusFilter === 'all' && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                              row.status === 'open'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            }`}
                          >
                            {row.status}
                          </span>
                        )}
                        <span className="text-zinc-500 tabular-nums">
                          {new Date(row.last_seen_at).toLocaleString()}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopyDiagnosis(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white text-[11px] font-semibold text-zinc-800 hover:bg-zinc-50 hover:border-zinc-300 transition-colors"
                        >
                          {isCopied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          {isCopied ? 'Copied' : 'Copy Diagnosis'}
                        </button>
                        {row.status === 'open' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSetStatus(row.id, 'resolved')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black text-white text-[11px] font-semibold hover:bg-zinc-800 transition-colors disabled:opacity-50"
                          >
                            <Check className="w-3 h-3" />
                            Mark Resolved
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSetStatus(row.id, 'open')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-300 bg-white text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 transition-colors disabled:opacity-50"
                          >
                            <Archive className="w-3 h-3" />
                            Reopen
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="rounded-lg border border-zinc-200/80 bg-paper px-3 py-2 font-mono text-[11px] leading-relaxed text-zinc-900 break-words space-y-1">
                      {reasonParts.length > 1 ? (
                        reasonParts.map((part, pIdx) => (
                          <div key={`${row.id}-part-${pIdx}`} className="flex items-start gap-1.5">
                            <span className="text-zinc-500 select-none">•</span>
                            <span>{part}</span>
                          </div>
                        ))
                      ) : (
                        <div>{row.error_message}</div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono">
                        <span className="px-2 py-0.5 rounded-md bg-zinc-100/90 text-zinc-700">
                          file: {row.file_name}
                        </span>
                        {row.batch_id && (
                          <span className="px-2 py-0.5 rounded-md bg-zinc-100/90 text-zinc-700">
                            batch: {row.batch_id}
                          </span>
                        )}
                        {row.case_id && (
                          <span className="px-2 py-0.5 rounded-md bg-zinc-100/90 text-zinc-700">
                            case: {row.case_id}
                          </span>
                        )}
                      </div>
                      {Array.isArray(row.sample_items) && row.sample_items.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedSamplesId(samplesOpen ? null : row.id)}
                          className="inline-flex items-center gap-1 text-black font-semibold hover:underline"
                        >
                          {samplesOpen
                            ? 'Hide sample files'
                            : `View ${row.sample_items.length} sample file(s)`}
                          {samplesOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        </button>
                      )}
                    </div>

                    {samplesOpen && row.sample_items.length > 0 && (
                      <div className="max-h-48 overflow-y-auto overscroll-contain rounded-lg border border-zinc-200 bg-zinc-50/70 divide-y divide-zinc-200/70 text-[11px]">
                        {row.sample_items.map((sample, idx) => (
                          <div key={`${row.id}-sample-${idx}`} className="px-3 py-2 space-y-0.5 bg-white">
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
