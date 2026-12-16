import type { ReviewErrorTag, ReviewHighlight, ReviewScores, ReviewVerdict } from './review.types';

/** One anonymised review of a disputed case ("Reviewer 1", "Reviewer 2"). */
export interface DisputedReview {
  label: string;
  scores: ReviewScores;
  overall: number;
  verdict: ReviewVerdict;
  notes: string | null;
  error_tags: ReviewErrorTag[];
  highlights: ReviewHighlight[];
}

export interface DisputedCase {
  upload_id: string;
  case_id: string;
  corpus_seq: number | null;
  storage_path: string;
  task: string | null;
  language: string | null;
  reviews: DisputedReview[];
  updated_at: string;
}

export interface GoldCase {
  id: string;
  corpus_seq: number | null;
  case_id: string;
  expected_verdict: ReviewVerdict;
  expected_tags: ReviewErrorTag[];
  expected_overall: number | null;
  note: string | null;
  is_active: boolean;
  attempts: number;
  passed: number;
  created_at: string;
}

export interface ReviewerQuality {
  reviewer_id: string;
  name: string;
  reviews: number;
  median_seconds: number | null;
  fast_reviews: number;
  gold_attempts: number;
  gold_passed: number;
  pair_count: number;
  pair_agreement: number | null;
}

/** review_quality_summary(): agreement between independent reviewers and reviewer reliability. */
export interface ReviewQualitySummary {
  pairs: number;
  observed_agreement: number | null;
  kappa: number | null;
  mean_abs_overall_diff: number | null;
  disputed_open: number;
  double_open: number;
  gold_active: number;
  reviewed_cases: number;
  reviewers: ReviewerQuality[];
}

export interface ArchiveReviewFlag {
  upload_id: string;
  corpus_seq: number | null;
  storage_path: string;
  author_id: string;
  author_name: string;
  reviewed_cases: number;
  rejected: number;
  needs_fix: number;
  defect_rate: number;
  avg_overall: number | null;
  error_tags: ReviewErrorTag[];
  last_reviewed_at: string;
}
