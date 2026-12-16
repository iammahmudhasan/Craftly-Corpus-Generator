/** Rubric criteria scored 1..5 (mirrors private.case_review_criteria() in SQL). */
export type ReviewCriterion =
  | 'correctness'
  | 'grounding'
  | 'naturalness'
  | 'language'
  | 'difficulty'
  | 'usefulness';

export type ReviewScores = Record<ReviewCriterion, number>;

export type ReviewVerdict = 'approved' | 'needs_fix' | 'rejected';

/** Tier and sample rate are computed in SQL (private.contributor_review_quality). */
export type ContributorTier = 'new' | 'standard' | 'trusted' | 'at_risk';

export interface ReviewArchive {
  upload_id: string;
  corpus_seq: number | null;
  storage_path: string;
  original_filename: string;
  author_id: string;
  author_name: string;
  case_count: number;
  uploaded_at: string;
  tier: ContributorTier;
  sample_rate: number;
  cases_to_review: number;
}

export interface ReviewMessage {
  role: string;
  content: string;
  toolCalls: { name: string; args: string }[];
}

export interface ReviewExhibit {
  id: string;
  title: string;
  path: string;
  text: string | null;
}

/** One case, normalised from either the r12.1 (`cases.jsonl`) or v22 (`CASES.jsonl`) archive format. */
export interface ReviewCase {
  caseId: string;
  task: string;
  language: string;
  difficulty: string;
  messages: ReviewMessage[];
  exhibits: ReviewExhibit[];
  answer: string | null;
  selfReportedVerdict: string | null;
}

export interface ContributorReviewStat {
  user_id: string;
  contributor_name: string;
  archives: number;
  reviewed_archives: number;
  reviewed_cases: number;
  avg_overall: number | null;
  approved: number;
  needs_fix: number;
  rejected: number;
  tier: ContributorTier;
  sample_rate: number;
  last_reviewed_at: string | null;
}

export interface CaseReviewRow {
  id: string;
  upload_id: string;
  corpus_seq: number | null;
  case_id: string;
  task: string | null;
  author_id: string;
  reviewer_id: string;
  overall: number;
  verdict: ReviewVerdict;
  notes: string | null;
  created_at: string;
}
