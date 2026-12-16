import type { ReviewErrorTag, ReviewHighlight, ReviewVerdict } from './review.types';

export type CaseQualityStatus = 'reviewed' | 'agreed' | 'disputed' | 'adjudicated';

/** my_case_feedback(): the final outcome of one of my reviewed cases (reviewer stays anonymous). */
export interface CaseFeedback {
  upload_id: string;
  corpus_seq: number | null;
  case_id: string;
  task: string | null;
  language: string | null;
  status: CaseQualityStatus;
  final_verdict: ReviewVerdict | null;
  final_overall: number | null;
  error_tags: ReviewErrorTag[];
  notes: string[];
  highlights: ReviewHighlight[];
  updated_at: string;
  acknowledged_at: string | null;
}
