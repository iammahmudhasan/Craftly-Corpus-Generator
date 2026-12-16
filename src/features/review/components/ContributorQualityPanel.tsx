import React from 'react';
import { Award, Loader2, RefreshCw } from 'lucide-react';
import { ERROR_TAG_LABELS, TIER_LABELS } from '../review.constants';
import { useReviewInsights } from '../reviewAdmin.controller';
import type { CaseReviewRow, ContributorReviewStat } from '../review.types';

const VERDICT_TEXT: Record<CaseReviewRow['verdict'], { label: string; className: string }> = {
  approved: { label: 'Approved', className: 'text-emerald-700' },
  needs_fix: { label: 'Needs fix', className: 'text-amber-700' },
  rejected: { label: 'Rejected', className: 'text-rose-700' },
};

const scoreClass = (v: number | null) =>
  v == null ? 'text-zinc-400' : v >= 4.2 ? 'text-emerald-700' : v < 3 ? 'text-rose-700' : 'text-black';

const ContributorRow: React.FC<{ s: ContributorReviewStat }> = ({ s }) => {
  const tier = TIER_LABELS[s.tier];
  const coverage = s.archives > 0 ? Math.round((s.reviewed_archives / s.archives) * 1000) / 10 : 0;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 px-4 py-3.5 md:grid-cols-[minmax(0,1.6fr)_90px_90px_150px_110px] md:items-center">
      <div className="min-w-0">
        <p className="truncate text-[13px] font-semibold text-black">{s.contributor_name}</p>
        <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${tier.className}`}>
          {tier.label} · {Math.round(s.sample_rate * 100)}% sampled
        </span>
      </div>
      <p className={`text-right text-lg font-bold tabular-nums md:text-left ${scoreClass(s.avg_overall)}`}>
        {s.avg_overall?.toFixed(2) ?? '—'}
      </p>
      <p className="text-[12px] tabular-nums text-zinc-600 md:text-[13px]">
        <span className="md:hidden">Reviewed: </span>
        {s.reviewed_cases.toLocaleString()} cases
      </p>
      <p className="text-right text-[12px] tabular-nums md:text-left md:text-[13px]">
        <span className="text-emerald-700">{s.approved}</span>
        <span className="text-zinc-300"> / </span>
        <span className="text-amber-700">{s.needs_fix}</span>
        <span className="text-zinc-300"> / </span>
        <span className="text-rose-700">{s.rejected}</span>
      </p>
      <p className="col-span-2 text-[11.5px] tabular-nums text-zinc-500 md:col-span-1 md:text-[12px]">
        {s.reviewed_archives.toLocaleString()} of {s.archives.toLocaleString()} archives ({coverage}%)
      </p>
    </li>
  );
};

/** Contributor quality board (scores, tiers, coverage) and the latest reviews. */
export const ContributorQualityPanel: React.FC<{ refreshKey: number }> = ({ refreshKey }) => {
  const { stats, recent, loading, error, reload, markGold, busyId, madeGold } = useReviewInsights(refreshKey);
  const names = new Map(stats.map((s) => [s.user_id, s.contributor_name]));

  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white">
        <header className="flex items-center justify-between gap-3 border-b border-zinc-100 px-4 py-3.5">
          <div>
            <h3 className="text-[14px] font-semibold text-black">Contributor quality</h3>
            <p className="text-[12px] text-zinc-500">Lowest scores first. Low scores are sampled more often.</p>
          </div>
          <button
            type="button"
            onClick={() => void reload()}
            aria-label="Refresh"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 text-zinc-600 hover:border-zinc-400 cursor-pointer"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </button>
        </header>
        <div className="hidden grid-cols-[minmax(0,1.6fr)_90px_90px_150px_110px] gap-x-3 border-b border-zinc-100 bg-[#FAFAFA] px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400 md:grid">
          <span>Contributor</span>
          <span>Avg score</span>
          <span>Reviewed</span>
          <span>Approve / Fix / Reject</span>
          <span>Coverage</span>
        </div>
        {error && <p className="px-4 py-3 text-[13px] text-rose-700">{error}</p>}
        <ul className="divide-y divide-zinc-100">
          {stats.map((s) => (
            <ContributorRow key={s.user_id} s={s} />
          ))}
        </ul>
        {!loading && stats.length === 0 && !error && (
          <p className="px-4 py-8 text-center text-[13px] text-zinc-500">No contributors yet.</p>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white">
        <h3 className="border-b border-zinc-100 px-4 py-3.5 text-[14px] font-semibold text-black">Latest reviews</h3>
        {recent.length === 0 ? (
          <p className="px-4 py-8 text-center text-[13px] text-zinc-500">No reviews yet. Start in the Review queue tab.</p>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {recent.map((r) => (
              <li key={r.id} className="px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 truncate text-[13px] font-semibold text-black">
                    #{r.corpus_seq ?? '—'} · <span className="font-mono text-[12px] font-normal">{r.case_id}</span>
                  </p>
                  <span className={`shrink-0 text-[12px] font-semibold ${VERDICT_TEXT[r.verdict].className}`}>
                    {VERDICT_TEXT[r.verdict].label} · {r.overall.toFixed(2)}
                  </span>
                </div>
                <p className="truncate text-[12px] text-zinc-500">
                  {names.get(r.author_id) ?? 'Contributor'} · {r.task ?? '—'} ·{' '}
                  {new Date(r.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </p>
                {r.error_tags.length > 0 && (
                  <p className="mt-1 flex flex-wrap gap-1">
                    {r.error_tags.map((t) => (
                      <span key={t} className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-medium text-rose-700">
                        {ERROR_TAG_LABELS[t] ?? t}
                      </span>
                    ))}
                  </p>
                )}
                {r.notes && <p className="mt-1 line-clamp-2 text-[12px] text-zinc-600">{r.notes}</p>}
                {r.assignment_kind !== 'gold' && (
                  <button
                    type="button"
                    disabled={busyId === r.id || madeGold.has(r.id)}
                    onClick={() => void markGold(r.id, '')}
                    title="Use this review as a known-answer check for other reviewers"
                    className="mt-1.5 inline-flex h-7 items-center gap-1 rounded-full border border-zinc-200 px-2.5 text-[11px] font-semibold text-zinc-700 hover:border-black disabled:opacity-60 cursor-pointer"
                  >
                    <Award className="h-3 w-3" />
                    {madeGold.has(r.id) ? 'Gold case' : 'Make gold case'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
