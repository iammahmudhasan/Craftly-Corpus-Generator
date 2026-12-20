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

/** Defect tags (mirrors private.case_review_error_tags() in SQL). */
export type ReviewErrorTag =
  | 'wrong_answer'
  | 'calculation_error'
  | 'ungrounded_claim'
  | 'wrong_citation'
  | 'hallucinated_source'
  | 'unnatural_prompt'
  | 'robotic_response'
  | 'translationese'
  | 'language_errors'
  | 'too_easy'
  | 'templated'
  | 'incomplete'
  | 'unsafe'
  | 'over_refusal'
  | 'pii'
  | 'formatting';

/** Tier and sample rate are computed in SQL (private.contributor_review_quality). */
export type ContributorTier = 'new' | 'standard' | 'trusted' | 'at_risk';

/** A passage a reviewer flagged. message_index -1 is the expected answer. */
export interface ReviewHighlight {
  message_index: number;
  quote: string;
  note: string;
}

export interface ReviewAssignmentRef {
  assignment_id: string;
  case_id: string;
}

/**
 * Next unit of work from next_review_task(). Blind: it never names the author.
 * kind 'sample' means a fresh archive whose cases the client picks and then claims;
 * 'resume' and 'assigned' already carry claimed assignments.
 */
export interface ReviewTask {
  kind: 'sample' | 'resume' | 'assigned';
  upload_id: string;
  corpus_seq: number | null;
  storage_path: string;
  uploaded_at: string;
  tier: ContributorTier | null;
  sample_rate: number | null;
  cases_to_review: number;
  assignments: ReviewAssignmentRef[] | null;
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
  /** Every quote checked against its exhibit (absent on old exemplar snapshots). */
  quoteChecks?: ReviewQuoteCheck[];
}

/** One quote of passages/citations/noise and whether the exhibit really holds it. */
export interface ReviewQuoteCheck {
  list: 'passages' | 'citations' | 'noise';
  index: number;
  exhibitId: string;
  quote: string;
  /** The exhibit text at char_start:char_end, when the quote gives offsets. */
  atSpan: string | null;
  ok: boolean;
  reason: string;
}

/** A case ready to review: the claimed assignment and its content. */
export interface ReviewItem {
  assignmentId: string;
  reviewCase: ReviewCase;
  /** Open batch-gate flags on this case (rule: detail); such a case cannot be approved. */
  gateFlags?: string[];
}

export interface GateFlagRow {
  case_id: string;
  rule: string;
  detail: string | null;
}

export interface ReviewSubmission {
  scores: ReviewScores;
  verdict: ReviewVerdict;
  notes: string;
  errorTags: ReviewErrorTag[];
  highlights: ReviewHighlight[];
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
  error_tags: ReviewErrorTag[];
  assignment_kind: 'sample' | 'double' | 'gold';
  created_at: string;
}
