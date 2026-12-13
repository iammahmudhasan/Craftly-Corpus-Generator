import { supabase } from '../../lib/supabase';
import type { WorkspaceUploadSummaryRow } from '../../lib/workspaceNav';
import type {
  CachedWorkWorkspaceState,
  WorkAttendanceRecord,
  WorkLeaveRequestRecord,
  WorkTaskRecord,
} from './workspace.types';

/** Queries recent non-failed corpus upload rows for workspace summary cards. */
export async function fetchWorkspaceSummaryRows(params: {
  userId: string;
  mineOnly: boolean;
}): Promise<{ rows: WorkspaceUploadSummaryRow[]; totalCount: number } | null> {
  let query = supabase
    .from('corpus_uploads')
    .select(
      'id, batch_id, uploaded_by, original_filename, storage_path, corpus_seq, file_size_bytes, status, training_status, quality_status, is_trashed, created_at',
      { count: 'estimated' }
    )
    .eq('is_trashed', false)
    .neq('status', 'failed')
    .order('created_at', { ascending: false })
    .limit(150);

  if (params.mineOnly) {
    query = query.eq('uploaded_by', params.userId);
  }

  const { data, count, error } = await query;
  if (error) return null;
  return {
    rows: (data ?? []) as WorkspaceUploadSummaryRow[],
    totalCount: typeof count === 'number' ? count : (data?.length ?? 0),
  };
}

/** Fetches work tasks, daily attendance, and leave requests in parallel, falling back to cache on error. */
export async function fetchWorkWorkspaceSnapshot(
  fallback: CachedWorkWorkspaceState
): Promise<CachedWorkWorkspaceState> {
  const [tasksRes, attRes, leavesRes] = await Promise.all([
    supabase
      .from('work_tasks')
      .select(
        'id, submitted_by, submitter_name, department_id, notes, attachments, status, reviewed_by, reviewed_at, created_at, updated_at'
      )
      .order('created_at', { ascending: false })
      .limit(120),
    supabase
      .from('work_attendance')
      .select('id, user_id, user_name, department_id, attendance_date, status, note, marked_at')
      .order('attendance_date', { ascending: false })
      .limit(120),
    supabase
      .from('work_leave_requests')
      .select(
        'id, requester_id, requester_name, department_id, leave_type, start_date, end_date, reason, status, reviewed_by, reviewed_at, created_at, updated_at'
      )
      .order('created_at', { ascending: false })
      .limit(80),
  ]);

  return {
    tasks: !tasksRes.error && Array.isArray(tasksRes.data) ? (tasksRes.data as WorkTaskRecord[]) : fallback.tasks,
    attendance:
      !attRes.error && Array.isArray(attRes.data) ? (attRes.data as WorkAttendanceRecord[]) : fallback.attendance,
    leaves:
      !leavesRes.error && Array.isArray(leavesRes.data)
        ? (leavesRes.data as WorkLeaveRequestRecord[])
        : fallback.leaves,
  };
}
