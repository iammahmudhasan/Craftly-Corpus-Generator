import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import type { DepartmentShiftRequest } from '../../lib/accountProfile';
import type { DepartmentId } from '../../types/database';

function isShiftTableMissingError(error: { code?: string; message?: string }): boolean {
  const msg = String(error.message || '').toLowerCase();
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    msg.includes('department_shift_requests')
  );
}

/** Fetch recent department shift requests when the table is provisioned. */
export async function fetchDepartmentShiftRequests(): Promise<{
  rows?: DepartmentShiftRequest[];
  tableMissing?: boolean;
}> {
  const { data, error } = await supabase
    .from('department_shift_requests')
    .select(
      'id, requester_id, requester_name, from_department, to_department, reason, status, reviewed_by, reviewed_at, created_at, updated_at'
    )
    .order('created_at', { ascending: false })
    .limit(30);

  if (error) {
    if (isShiftTableMissingError(error)) {
      return { tableMissing: true };
    }
    return {};
  }
  return { rows: (data ?? []) as DepartmentShiftRequest[] };
}

/** Persist a new department shift request, falling back gracefully if migration is pending. */
export async function insertDepartmentShiftRequest(params: {
  userId?: string | null;
  displayName: string;
  fromDepartment: DepartmentId;
  toDepartment: DepartmentId;
  reason: string;
  tableMissing: boolean;
}): Promise<{ row: DepartmentShiftRequest; tableMissing?: boolean }> {
  const nowIso = new Date().toISOString();
  const localId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `shift-${Date.now()}`;

  const optimistic: DepartmentShiftRequest = {
    id: localId,
    requester_id: params.userId || 'local-user',
    requester_name: params.displayName,
    from_department: params.fromDepartment,
    to_department: params.toDepartment,
    reason: params.reason.trim(),
    status: 'pending',
    reviewed_by: null,
    reviewed_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  if (isSupabaseConfigured && params.userId && !params.tableMissing) {
    const { data, error } = await supabase
      .from('department_shift_requests')
      .insert({
        requester_id: params.userId,
        requester_name: params.displayName,
        from_department: params.fromDepartment,
        to_department: params.toDepartment,
        reason: params.reason.trim(),
      })
      .select(
        'id, requester_id, requester_name, from_department, to_department, reason, status, reviewed_by, reviewed_at, created_at, updated_at'
      )
      .single();

    if (error) {
      if (isShiftTableMissingError(error)) {
        return { row: optimistic, tableMissing: true };
      }
      throw new Error(error.message);
    }
    if (data) {
      return { row: data as DepartmentShiftRequest };
    }
  }

  return { row: optimistic };
}

/** Update status of an existing department shift request row. */
export async function updateDepartmentShiftStatus(params: {
  requestId: string;
  userId?: string | null;
  nextStatus: 'approved' | 'declined' | 'cancelled';
  nowIso: string;
  tableMissing: boolean;
}): Promise<void> {
  if (!isSupabaseConfigured || !params.userId || params.tableMissing) return;
  const updatePayload =
    params.nextStatus === 'cancelled'
      ? { status: params.nextStatus }
      : {
          status: params.nextStatus,
          reviewed_by: params.userId,
          reviewed_at: params.nowIso,
        };
  const { error } = await supabase
    .from('department_shift_requests')
    .update(updatePayload)
    .eq('id', params.requestId);
  if (error) {
    throw new Error(error.message);
  }
}
