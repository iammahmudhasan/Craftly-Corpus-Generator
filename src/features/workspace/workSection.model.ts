import type { DepartmentId } from '../../lib/workspaceDepartments';
import type {
  WorkAttachmentMeta,
  WorkAttendanceRecord,
  WorkAttendanceStatus,
  WorkLeaveRequestRecord,
  WorkLeaveType,
  WorkTaskRecord,
  WorkTaskStatus,
} from '../../lib/workspaceWork';

export function buildLocalAttendanceRecord(params: {
  existingId?: string;
  userId?: string | null;
  displayName: string;
  departmentId: DepartmentId;
  todayKey: string;
  status: WorkAttendanceStatus;
  trimmedNote: string;
  nowIso: string;
}): WorkAttendanceRecord {
  return {
    id: params.existingId || `att-${params.todayKey}`,
    user_id: params.userId || 'local-user',
    user_name: params.displayName,
    department_id: params.departmentId,
    attendance_date: params.todayKey,
    status: params.status,
    note: params.trimmedNote,
    marked_at: params.nowIso,
  };
}

export function buildLocalWorkTaskRecord(params: {
  taskId: string;
  userId?: string | null;
  displayName: string;
  departmentId: DepartmentId;
  trimmedNotes: string;
  attachments: WorkAttachmentMeta[];
  nowIso: string;
}): WorkTaskRecord {
  return {
    id: params.taskId,
    submitted_by: params.userId || 'local-user',
    submitter_name: params.displayName,
    department_id: params.departmentId,
    notes: params.trimmedNotes,
    attachments: params.attachments,
    status: 'submitted',
    reviewed_by: null,
    reviewed_at: null,
    created_at: params.nowIso,
    updated_at: params.nowIso,
  };
}

export function buildLocalLeaveRequestRecord(params: {
  localId: string;
  userId?: string | null;
  displayName: string;
  departmentId: DepartmentId;
  leaveType: WorkLeaveType;
  startDate: string;
  endDate: string;
  trimmedReason: string;
  nowIso: string;
}): WorkLeaveRequestRecord {
  return {
    id: params.localId,
    requester_id: params.userId || 'local-user',
    requester_name: params.displayName,
    department_id: params.departmentId,
    leave_type: params.leaveType,
    start_date: params.startDate,
    end_date: params.endDate,
    reason: params.trimmedReason,
    status: 'pending',
    reviewed_by: null,
    reviewed_at: null,
    created_at: params.nowIso,
    updated_at: params.nowIso,
  };
}

export function formatWorkAttachmentBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function generateWorkRecordId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}`;
}

/** The CEO reviews everyone; a chief reviews their own unit. The database decides which rows (docs/decisions/0025). */
export function canReviewWork(access: { isCeo: boolean; positionTitle: string }): boolean {
  return access.isCeo || /^chief /i.test(access.positionTitle);
}

export function filterVisibleWorkTasks(
  workTasks: WorkTaskRecord[],
  canReviewTeamWork: boolean,
  taskScopeFilter: 'mine' | 'all',
  userId?: string | null
): WorkTaskRecord[] {
  if (canReviewTeamWork && taskScopeFilter === 'all') {
    return workTasks;
  }
  if (userId) {
    return workTasks.filter((t) => t.submitted_by === userId);
  }
  return workTasks;
}

export function upsertLocalAttendanceList(
  attendanceRecords: WorkAttendanceRecord[],
  persisted: WorkAttendanceRecord
): WorkAttendanceRecord[] {
  return [
    persisted,
    ...attendanceRecords.filter(
      (r) => !(r.user_id === persisted.user_id && r.attendance_date === persisted.attendance_date)
    ),
  ];
}

export function applyLeaveStatusUpdate(
  leaveRequests: WorkLeaveRequestRecord[],
  leaveId: string,
  nextStatus: 'approved' | 'declined' | 'cancelled',
  userId: string | null | undefined,
  nowIso: string
): WorkLeaveRequestRecord[] {
  return leaveRequests.map((item) =>
    item.id === leaveId
      ? {
          ...item,
          status: nextStatus,
          reviewed_by: nextStatus === 'cancelled' ? null : userId || 'reviewer',
          reviewed_at: nextStatus === 'cancelled' ? null : nowIso,
          updated_at: nowIso,
        }
      : item
  );
}

export function applyTaskStatusUpdate(
  workTasks: WorkTaskRecord[],
  taskId: string,
  nextStatus: WorkTaskStatus,
  userId: string | null | undefined,
  nowIso: string
): WorkTaskRecord[] {
  return workTasks.map((t) =>
    t.id === taskId
      ? {
          ...t,
          status: nextStatus,
          reviewed_by: userId || 'reviewer',
          reviewed_at: nowIso,
          updated_at: nowIso,
        }
      : t
  );
}
