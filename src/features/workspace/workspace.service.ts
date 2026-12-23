import { supabase } from '../../lib/supabase';
import type { WorkspaceUploadSummaryRow } from '../../lib/workspaceNav';
import type {
  CachedWorkWorkspaceState,
  UploadDay,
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

const TASK_FIELDS =
  'id, submitted_by, submitter_name, department_id, notes, as_intern, attachments, status, reviewed_by, reviewed_at, review_note, created_at, updated_at';
const LEAVE_FIELDS =
  'id, requester_id, requester_name, department_id, leave_type, start_date, end_date, reason, status, reviewed_by, reviewed_at, created_at, updated_at';

/** One list without repeats, newest first. */
export function mergeById<T extends { id: string; created_at: string }>(...lists: T[][]): T[] {
  const byId = new Map(lists.flat().map((row) => [row.id, row]));
  return [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** One failed read fails the list, so the cached one stays on the page. */
async function readAll<T>(queries: PromiseLike<{ data: unknown; error: unknown }>[]): Promise<T[][] | null> {
  const results = await Promise.all(queries);
  return results.some((r) => r.error || !Array.isArray(r.data)) ? null : results.map((r) => r.data as T[]);
}

/**
 * The member's own work, attendance and leave; for a reviewer also the unit's: everything that
 * still waits, and the latest decided. Own rows are asked for by themselves: a busy unit would
 * push them out of a shared list.
 */
export async function fetchWorkWorkspaceSnapshot(params: {
  userId: string;
  reviewsUnit: boolean;
  /** Read when the answers are here: something may have been submitted meanwhile. */
  fallback: () => CachedWorkWorkspaceState;
}): Promise<{ lists: CachedWorkWorkspaceState; complete: boolean }> {
  const { userId, reviewsUnit } = params;
  const tasks = () => supabase.from('work_tasks').select(TASK_FIELDS).order('created_at', { ascending: false });
  const leaves = () => supabase.from('work_leave_requests').select(LEAVE_FIELDS).order('created_at', { ascending: false });
  const [taskLists, attendance, leaveLists, uploadDays] = await Promise.all([
    readAll<WorkTaskRecord>([
      tasks().eq('submitted_by', userId).limit(120),
      ...(reviewsUnit ? [tasks().in('status', ['submitted', 'in_review']).limit(200), tasks().limit(120)] : []),
    ]),
    readAll<WorkAttendanceRecord>([
      supabase
        .from('work_attendance')
        .select('id, user_id, user_name, department_id, attendance_date, status, note, marked_at')
        .eq('user_id', userId)
        .order('attendance_date', { ascending: false })
        .limit(400),
    ]),
    readAll<WorkLeaveRequestRecord>([
      leaves().eq('requester_id', userId).limit(80),
      ...(reviewsUnit ? [leaves().eq('status', 'pending').limit(200), leaves().limit(80)] : []),
    ]),
    readAll<UploadDay>([
      supabase.rpc('my_upload_days', { p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' }),
    ]),
  ]);
  const fallback = params.fallback();
  const complete = Boolean(taskLists && attendance && leaveLists);
  const lists = {
    tasks: taskLists ? mergeById(...taskLists) : fallback.tasks,
    attendance: attendance ? attendance[0] : fallback.attendance,
    leaves: leaveLists ? mergeById(...leaveLists) : fallback.leaves,
    uploadDays: uploadDays ? uploadDays[0] : fallback.uploadDays,
    known: complete || fallback.known,
  };
  return { lists, complete };
}
