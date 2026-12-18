/** Where a contributor stands in tier calibration (10 reviewed cases set a tier). */
export type ReviewPriorityPhase = 'calibrate' | 'in_review' | 'calibrated' | 'no_r12';

/** One contributor in the review plan, without a name (the queue stays blind). */
export interface ReviewPriorityRow {
  rank: number;
  phase: ReviewPriorityPhase;
  archives: number;
  r12_archives: number;
  share_of_r12: number;
  reviewed: number;
  in_progress: number;
  needed: number;
  tier: string;
  is_me: boolean;
}

export interface ReviewPrioritySummary {
  contributors: number;
  calibrated: number;
  /** Share of R12 archives whose author already has a real tier. */
  calibratedShare: number;
  /** Reviews still needed before every contributor with R12 data has a tier. */
  reviewsNeeded: number;
  /** Of those, reviews only another admin can do (the caller's own uploads). */
  reviewsNeededByOthers: number;
  /** Share of R12 data calibrated once the top three contributors are done. */
  topThreeShare: number;
}
