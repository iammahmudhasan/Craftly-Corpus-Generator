import type { CodingTaskCheck, CodingTaskStatus } from './tasks.types';

export type CodingTaskReviewStatus = 'unreviewed' | 'approved' | 'needs_fix' | 'rejected';
export type CodingTaskVerdict = Exclude<CodingTaskReviewStatus, 'unreviewed'>;
export type AdminTaskFilter = 'queue' | 'all' | 'approved' | 'needs_fix' | 'review_rejected' | 'validator_rejected' | 'pending';

export interface AdminCodingTask {
  task_id: string;
  status: CodingTaskStatus;
  tier: 'A' | 'B' | 'C' | null;
  kind: string | null;
  statement_language: string | null;
  origin: string | null;
  source_ref: string | null;
  f2p_count: number | null;
  p2p_count: number | null;
  hidden_count: number | null;
  source_files: number | null;
  source_lines: number | null;
  rejection_reason: string | null;
  duplicate_of: string | null;
  package_bytes: number;
  created_at: string;
  validated_at: string | null;
  review_status: CodingTaskReviewStatus;
  review_note: string | null;
  reviewed_at: string | null;
  uploaded_by: string | null;
  uploader_name: string;
  reviewer_name: string | null;
}

export interface AdminTaskContributor {
  user_id: string | null;
  name: string;
  total: number;
  accepted: number;
  rejected: number;
  pending: number;
  approved: number;
  needs_fix: number;
  tier_b: number;
  last_upload: string;
}

export interface AdminTaskTotals {
  all: number;
  pending: number;
  accepted: number;
  rejected: number;
  review_queue: number;
  approved: number;
  needs_fix: number;
  review_rejected: number;
  approved_tier_b: number;
}

export interface AdminTaskList {
  totals: AdminTaskTotals;
  contributors: AdminTaskContributor[];
  matched: number;
  tasks: AdminCodingTask[];
}

export type TaskFileSection = 'repo' | 'visible' | 'hidden' | 'solution' | 'other';

export interface TaskPackageFile {
  section: TaskFileSection;
  path: string;
  bytes: number;
  text: string;
  truncated: boolean;
}

export interface TaskReviewRecord {
  verdict: CodingTaskVerdict;
  note: string | null;
  checklist: Record<string, boolean>;
  created_at: string;
  current: boolean;
  reviewer_name: string | null;
}

export interface TaskPackageSpec {
  statement?: string;
  statement_language?: string;
  kind?: string;
  difficulty_claim?: string;
  runtime?: { python?: string };
  grader?: { fail_to_pass?: string[]; pass_to_pass?: string[]; timeout_sec?: number };
  provenance?: { origin?: string; spdx_licence?: string | null; upstream_url?: string | null };
}

export interface TaskPackageView {
  task_id: string;
  status: CodingTaskStatus;
  tier: 'A' | 'B' | 'C' | null;
  review_status: CodingTaskReviewStatus;
  source_ref: string | null;
  own_task: boolean;
  intact: boolean;
  checks: CodingTaskCheck[];
  reviews: TaskReviewRecord[];
  spec: TaskPackageSpec | null;
  files: TaskPackageFile[];
}

export type ReviewChecklist = Record<string, boolean | undefined>;
