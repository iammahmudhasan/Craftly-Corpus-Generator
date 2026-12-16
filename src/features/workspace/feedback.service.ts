import { supabase } from '../../lib/supabase';
import type {
  FeedbackKind,
  FeedbackPriority,
  FeedbackStatus,
  WorkspaceFeedbackItem,
} from '../../lib/workspaceFeedback';
import type { DepartmentId } from '../../types/database';
import { uniqueRealtimeChannelName } from '../../lib/realtimeChannel';

const FEEDBACK_SELECT_FIELDS =
  'id, kind, title, description, priority, status, admin_note, department_id, submitted_by, submitter_name, submitter_role_title, reviewed_by, reviewed_at, created_at, updated_at';

/** Return true when Supabase error indicates workspace_feedback table does not exist yet. */
export function isMissingFeedbackTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as { code?: unknown }).code || '').trim();
  const msg = String((err as { message?: unknown }).message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('workspace_feedback') && msg.includes('does not exist'))
  );
}

/** Load workspace feedback records ordered newest-first. */
export async function fetchWorkspaceFeedbackRows(): Promise<{
  rows?: WorkspaceFeedbackItem[];
  tableMissing?: boolean;
}> {
  const { data, error } = await supabase
    .from('workspace_feedback')
    .select(FEEDBACK_SELECT_FIELDS)
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    if (isMissingFeedbackTableError(error)) return { tableMissing: true };
    return {};
  }
  return { rows: (data ?? []) as WorkspaceFeedbackItem[] };
}

/** Subscribe to Supabase Realtime updates on workspace_feedback. */
export function subscribeWorkspaceFeedbackRealtime(
  realtimeChannel: string,
  eventTypeFilter: 'postgres_changes',
  onDelta: (
    eventType: 'INSERT' | 'UPDATE' | 'DELETE',
    newRow: WorkspaceFeedbackItem | null,
    oldRow: { id?: string | null } | null
  ) => void
): () => void {
  const channel = supabase
    .channel(uniqueRealtimeChannelName(realtimeChannel))
    .on(
      eventTypeFilter,
      { event: '*', schema: 'public', table: 'workspace_feedback' },
      (payload) => {
        onDelta(
          payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE',
          (payload.new ?? null) as WorkspaceFeedbackItem | null,
          (payload.old ?? null) as { id?: string | null } | null
        );
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

/** Persist a new feedback record to Supabase. */
export async function insertWorkspaceFeedbackRow(params: {
  kind: FeedbackKind;
  title: string;
  description: string;
  priority: FeedbackPriority;
  departmentId: DepartmentId;
  userId: string;
  displayName: string;
  roleTitle: string;
}): Promise<{ row?: WorkspaceFeedbackItem; tableMissing?: boolean }> {
  const { data: insertedRow, error } = await supabase
    .from('workspace_feedback')
    .insert({
      kind: params.kind,
      title: params.title,
      description: params.description,
      priority: params.priority,
      department_id: params.departmentId,
      submitted_by: params.userId,
      submitter_name: params.displayName,
      submitter_role_title: params.roleTitle,
    })
    .select(FEEDBACK_SELECT_FIELDS)
    .single();

  if (error) {
    if (isMissingFeedbackTableError(error)) return { tableMissing: true };
    throw new Error(error.message);
  }
  return { row: (insertedRow as WorkspaceFeedbackItem) ?? undefined };
}

/** Update status or resolution note on an existing feedback item. */
export async function updateWorkspaceFeedbackRow(params: {
  itemId: string;
  nextStatus: FeedbackStatus;
  resolvedNote: string | null;
  reviewerId: string;
  nowIso: string;
}): Promise<{ row?: WorkspaceFeedbackItem; tableMissing?: boolean }> {
  const { data: dbUpdated, error } = await supabase
    .from('workspace_feedback')
    .update({
      status: params.nextStatus,
      admin_note: params.resolvedNote,
      reviewed_by: params.reviewerId,
      reviewed_at: params.nowIso,
    })
    .eq('id', params.itemId)
    .select(FEEDBACK_SELECT_FIELDS)
    .single();

  if (error) {
    if (isMissingFeedbackTableError(error)) return { tableMissing: true };
    throw new Error(error.message);
  }
  return { row: (dbUpdated as WorkspaceFeedbackItem) ?? undefined };
}

/** Delete a feedback item row by id. */
export async function deleteWorkspaceFeedbackRow(itemId: string): Promise<void> {
  const { error } = await supabase
    .from('workspace_feedback')
    .delete()
    .eq('id', itemId);
  if (error && !isMissingFeedbackTableError(error)) {
    throw new Error(error.message);
  }
}
