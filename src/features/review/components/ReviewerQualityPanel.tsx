import React from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { FAST_REVIEW_SECONDS } from '../review.constants';
import { useReviewQualitySummary } from '../reviewAdmin.controller';
import { describeKappa } from '../reviewAdmin.model';
import { GoldCasesSection } from './GoldCasesSection';

const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`);

const Tile: React.FC<{ label: string; value: string; sub?: string }> = ({ label, value, sub }) => (
  <div className="rounded-2xl border border-zinc-200/90 bg-white px-4 py-3.5">
    <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-zinc-400">{label}</p>
    <p className="mt-1 text-xl font-bold tabular-nums text-black">{value}</p>
    {sub && <p className="mt-0.5 text-[11.5px] text-zinc-500">{sub}</p>}
  </div>
);

/** How reliable the reviews are: agreement between independent reviewers, gold accuracy and speed. */
export const ReviewerQualityPanel: React.FC<{ refreshKey: number }> = ({ refreshKey }) => {
  const { summary, loading, error, reload } = useReviewQualitySummary(refreshKey);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-[12.5px] text-zinc-500">About 1 in 10 cases gets a blind second review; about 1 in 10 tasks is a known-answer (gold) case.</p>
        <button
          type="button"
          onClick={() => void reload()}
          aria-label="Refresh"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 text-zinc-600 hover:border-zinc-400 cursor-pointer"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        </button>
      </div>
      {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">{error}</p>}

      {summary && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label="Agreement (κ)" value={summary.kappa == null ? '—' : summary.kappa.toFixed(2)} sub={describeKappa(summary.kappa, summary.pairs)} />
            <Tile label="Same verdict" value={pct(summary.observed_agreement)} sub={`${summary.pairs} double-reviewed cases`} />
            <Tile
              label="Score gap"
              value={summary.mean_abs_overall_diff == null ? '—' : summary.mean_abs_overall_diff.toFixed(2)}
              sub="Average overall difference"
            />
            <Tile label="Open work" value={`${summary.disputed_open} / ${summary.double_open}`} sub="Disputes / second reviews" />
          </div>

          <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white">
            <h3 className="border-b border-zinc-100 px-4 py-3.5 text-[14px] font-semibold text-black">Reviewers</h3>
            {summary.reviewers.length === 0 ? (
              <p className="px-4 py-8 text-center text-[13px] text-zinc-500">No reviews yet.</p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {summary.reviewers.map((r) => {
                  const fastShare = r.reviews ? r.fast_reviews / r.reviews : 0;
                  return (
                    <li key={r.reviewer_id} className="grid grid-cols-2 gap-x-3 gap-y-1 px-4 py-3 text-[12.5px] md:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))] md:items-center">
                      <p className="col-span-2 truncate font-semibold text-black md:col-span-1">{r.name}</p>
                      <p className="tabular-nums text-zinc-600">{r.reviews} reviews</p>
                      <p className="tabular-nums text-zinc-600">
                        Median {r.median_seconds == null ? '—' : `${Math.round(r.median_seconds)}s`}
                        {r.fast_reviews > 0 && (
                          <span className={fastShare > 0.2 ? ' font-semibold text-rose-700' : ' text-amber-700'}>
                            {' '}· {r.fast_reviews} under {FAST_REVIEW_SECONDS}s
                          </span>
                        )}
                      </p>
                      <p className="tabular-nums text-zinc-600">
                        Gold {r.gold_attempts ? `${r.gold_passed}/${r.gold_attempts}` : '—'}
                      </p>
                      <p className="tabular-nums text-zinc-600">Agrees {r.pair_count ? pct(r.pair_agreement) : '—'}</p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}

      <GoldCasesSection refreshKey={refreshKey} />
    </div>
  );
};
