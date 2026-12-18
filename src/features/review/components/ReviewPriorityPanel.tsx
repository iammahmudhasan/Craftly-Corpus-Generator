import React from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { CALIBRATION_CASES, PHASE_LABEL, calibrationProgress } from '../reviewPriority.model';
import { useReviewPriority } from '../reviewPriority.controller';
import type { ReviewPriorityRow } from '../reviewPriority.types';

const pct = (v: number) => `${Math.round(v * 100)}%`;

const Tile: React.FC<{ label: string; value: string; sub: string }> = ({ label, value, sub }) => (
  <div className="rounded-2xl border border-zinc-200/90 bg-white px-4 py-3.5">
    <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-zinc-400">{label}</p>
    <p className="mt-1 text-xl font-bold tabular-nums text-black">{value}</p>
    <p className="mt-0.5 text-[11.5px] text-zinc-500">{sub}</p>
  </div>
);

const PHASE_STYLE: Record<ReviewPriorityRow['phase'], string> = {
  calibrate: 'bg-amber-50 text-amber-800',
  in_review: 'bg-sky-50 text-sky-800',
  calibrated: 'bg-emerald-50 text-emerald-800',
  no_r12: 'bg-zinc-100 text-zinc-500',
};

const Row: React.FC<{ row: ReviewPriorityRow }> = ({ row }) => (
  <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
    <span className="w-8 text-[13px] font-semibold tabular-nums text-zinc-400">#{row.rank}</span>
    <div className="min-w-[9rem] flex-1">
      <p className="text-[13.5px] font-semibold text-black">
        {row.is_me ? 'Your uploads' : `Contributor ${row.rank}`}
        <span className="ml-2 font-normal text-zinc-500">
          {row.r12_archives.toLocaleString()} R12 · {pct(row.share_of_r12)} of training data
        </span>
      </p>
      {row.is_me && row.phase === 'calibrate' && (
        <p className="text-[11.5px] text-zinc-500">Only another admin can review these.</p>
      )}
    </div>
    <div
      className="flex w-44 items-center gap-2"
      aria-label={`${row.reviewed} of ${CALIBRATION_CASES} reviewed, ${row.in_progress} in progress`}
    >
      <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-100">
        <div className="absolute inset-y-0 left-0 rounded-full bg-zinc-300" style={{ width: pct(calibrationProgress(row)) }} />
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-black"
          style={{ width: pct(calibrationProgress({ reviewed: row.reviewed, in_progress: 0 })) }}
        />
      </div>
      <span className="w-16 text-right text-[12px] tabular-nums text-zinc-600">
        {Math.min(row.reviewed, CALIBRATION_CASES)}/{CALIBRATION_CASES}
        {row.in_progress > 0 && row.reviewed < CALIBRATION_CASES && <span className="text-zinc-400"> +{row.in_progress}</span>}
      </span>
    </div>
    <span className={`min-w-[9.5rem] rounded-full px-2 py-0.5 text-center text-[11px] font-semibold ${PHASE_STYLE[row.phase]}`}>
      {row.phase === 'calibrated' ? `Tier: ${row.tier}` : PHASE_LABEL[row.phase]}
    </span>
  </li>
);

/**
 * What to review first: every contributor's tier is set by their first 10 reviewed cases, and the tier sets the
 * training weight of all their unreviewed archives. The queue follows this order on its own; names stay hidden.
 */
export const ReviewPriorityPanel: React.FC<{ refreshKey: number }> = ({ refreshKey }) => {
  const { rows, summary, loading, error, reload } = useReviewPriority(refreshKey);

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <p className="max-w-2xl text-[12.5px] text-zinc-500">
          A contributor&apos;s first {CALIBRATION_CASES} reviewed cases set their tier, and the tier sets the training weight
          of all their unreviewed archives. The queue sends you to the contributors with the most R12 data first, three
          cases from each archive. Names stay hidden so reviews stay blind.
        </p>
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

      {rows.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label="Tiers set" value={`${summary.calibrated} / ${summary.contributors}`} sub="Contributors with R12 data" />
            <Tile label="Data with a tier" value={pct(summary.calibratedShare)} sub="Of R12 archives" />
            <Tile
              label="Reviews to go"
              value={summary.reviewsNeeded.toLocaleString()}
              sub={summary.reviewsNeededByOthers ? `${summary.reviewsNeededByOthers} need another admin` : 'Until every tier is set'}
            />
            <Tile label="First three" value={pct(summary.topThreeShare)} sub={`of the data, ${3 * CALIBRATION_CASES} reviews`} />
          </div>
          <ol className="divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200/90 bg-white">
            {rows.map((row) => (
              <Row key={row.rank} row={row} />
            ))}
          </ol>
        </>
      )}
    </div>
  );
};
