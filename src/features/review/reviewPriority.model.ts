import type { ReviewPriorityPhase, ReviewPriorityRow, ReviewPrioritySummary } from './reviewPriority.types';

/** Reviewed cases a contributor needs before their tier (and training weight) is set. */
export const CALIBRATION_CASES = 10;

export const PHASE_LABEL: Record<ReviewPriorityPhase, string> = {
  calibrate: 'Needs reviews',
  in_review: 'Reviews in progress',
  calibrated: 'Tier set',
  no_r12: 'Legacy only (not trained)',
};

/** Totals for the plan header: how far calibration has come and what is left. */
export function summarisePriority(rows: readonly ReviewPriorityRow[]): ReviewPrioritySummary {
  const withData = rows.filter((r) => r.r12_archives > 0);
  const calibrated = withData.filter((r) => r.phase === 'calibrated');
  const share = (list: readonly ReviewPriorityRow[]) => list.reduce((s, r) => s + r.share_of_r12, 0);
  const open = withData.filter((r) => r.phase === 'calibrate');
  return {
    contributors: withData.length,
    calibrated: calibrated.length,
    calibratedShare: share(calibrated),
    reviewsNeeded: open.reduce((s, r) => s + r.needed, 0),
    reviewsNeededByOthers: open.filter((r) => r.is_me).reduce((s, r) => s + r.needed, 0),
    topThreeShare: share([...withData].sort((a, b) => b.r12_archives - a.r12_archives).slice(0, 3)),
  };
}

/** 0–1 progress towards a tier, counting reviews already claimed. */
export function calibrationProgress(row: Pick<ReviewPriorityRow, 'reviewed' | 'in_progress'>): number {
  return Math.min(1, (row.reviewed + row.in_progress) / CALIBRATION_CASES);
}
