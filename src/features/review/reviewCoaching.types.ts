import type { ReviewCase, ReviewErrorTag } from './review.types';

/** A featured case: anonymous snapshot readable by every contributor. */
export interface CaseExemplar {
  id: string;
  task: string;
  language: string | null;
  overall: number;
  note: string | null;
  content: ReviewCase;
  is_active: boolean;
  created_at: string;
}

export interface ExemplarCandidate {
  upload_id: string;
  case_id: string;
  corpus_seq: number | null;
  storage_path: string;
  task: string | null;
  language: string | null;
  final_overall: number;
  updated_at: string;
}

export interface TagCount {
  tag: ReviewErrorTag;
  count: number;
}

export interface DefectBreakdown {
  reviewed: number;
  defective: number;
  top_tags: TagCount[];
}

/** defect_trends() */
export interface DefectTrends {
  since: string;
  reviewed: number;
  defective: number;
  tags: TagCount[];
  weeks: { week: string; reviewed: number; defective: number; tags: Partial<Record<ReviewErrorTag, number>> }[];
  by_task: (DefectBreakdown & { task: string })[];
  by_contributor: (DefectBreakdown & { name: string })[];
}
