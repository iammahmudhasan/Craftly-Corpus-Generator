export type CodingTaskStatus = 'pending' | 'validating' | 'accepted' | 'rejected';
export type CodingTaskCheckStatus = 'pass' | 'fail' | 'skip';

export interface CodingTaskCheck {
  id: string;
  name: string;
  status: CodingTaskCheckStatus;
  detail?: string | null;
}

export interface MyCodingTask {
  task_id: string;
  status: CodingTaskStatus;
  tier: 'A' | 'B' | 'C' | null;
  kind: string | null;
  statement_language: string | null;
  f2p_count: number | null;
  p2p_count: number | null;
  hidden_count: number | null;
  source_files: number | null;
  source_lines: number | null;
  rejection_reason: string | null;
  duplicate_of: string | null;
  created_at: string;
  validated_at: string | null;
  review_status?: 'unreviewed' | 'approved' | 'needs_fix' | 'rejected';
  review_note?: string | null;
  reviewed_at?: string | null;
  checks: CodingTaskCheck[];
}

export interface MyCodingTasksResponse {
  by_status: Partial<Record<CodingTaskStatus, number>>;
  by_review?: Partial<Record<string, number>>;
  tasks: MyCodingTask[];
}

export interface TaskUploadResult {
  ok: boolean;
  httpStatus: number;
  code: string;
  taskId: string | null;
  message: string;
}
