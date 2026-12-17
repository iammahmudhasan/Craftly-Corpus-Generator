import React from 'react';
import { Loader2 } from 'lucide-react';
import { describeReason } from '../training.model';
import type { TrainingSummary } from '../training.types';

const Stat: React.FC<{ label: string; value: string; sub?: string }> = ({ label, value, sub }) => (
  <div className="rounded-xl bg-zinc-50 px-3.5 py-3">
    <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-zinc-400">{label}</p>
    <p className="mt-0.5 text-xl font-bold tabular-nums text-black">{value}</p>
    {sub && <p className="text-[11px] text-zinc-500">{sub}</p>}
  </div>
);

const ReasonList: React.FC<{ title: string; counts: Record<string, number> }> = ({ title, counts }) => {
  const entries = Object.entries(counts).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return null;
  return (
    <div>
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-zinc-400">{title}</p>
      <ul className="space-y-0.5 text-[12.5px]">
        {entries.map(([reason, n]) => (
          <li key={reason} className="flex justify-between gap-3">
            <span className="text-zinc-600">{describeReason(reason)}</span>
            <span className="tabular-nums font-semibold text-black">{n.toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

/** What the current policy would put into training, computed by the database. */
export const TrainingPreviewCard: React.FC<{ summary: TrainingSummary | null; loading: boolean }> = ({ summary, loading }) => {
  if (!summary) {
    return (
      <p className="flex items-center gap-2 text-[13px] text-zinc-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Calculating…
      </p>
    );
  }
  return (
    <div className={`space-y-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
      <div className="flex items-center justify-between">
        <h3 className="text-[14px] font-semibold text-black">Preview</h3>
        {loading && <Loader2 className="h-4 w-4 animate-spin text-zinc-400" />}
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <Stat
          label="Cases"
          value={`~${summary.cases_estimated.toLocaleString()}`}
          sub={summary.archives_unknown_case_count ? `+ ${summary.archives_unknown_case_count} archives with unknown count` : 'Estimated'}
        />
        <Stat label="Archives" value={summary.archives_included.toLocaleString()} sub={`of ${summary.archives_total.toLocaleString()}`} />
        <Stat label="Human-approved" value={summary.cases_human_approved.toLocaleString()} sub="Reviewed and kept" />
        <Stat
          label="Dropped by review"
          value={Object.values(summary.cases_dropped_by_review ?? {}).reduce((a, b) => a + b, 0).toLocaleString()}
          sub="Reviewed cases left out"
        />
      </div>
      <ReasonList title="Archives left out" counts={summary.archives_excluded ?? {}} />
      <ReasonList title="Reviewed cases left out" counts={summary.cases_dropped_by_review ?? {}} />
    </div>
  );
};
