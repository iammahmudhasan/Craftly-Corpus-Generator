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
  if (bytes < 1024) return `${bytes} B`;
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

const LEADS = /^(chief |head of (operations|marketing|human resources|finance|public relations|engineering & research)( \+|$))/i;

/** The CEO reviews everyone; a chief and a head of department review their own unit. The database decides which rows (docs/decisions/0025). */
export function canReviewWork(access: { isCeo: boolean; positionTitle: string }): boolean {
  return access.isCeo || LEADS.test(access.positionTitle);
}

/** Both positions of somebody with an internship next to their own: "Accountant + Intern HR Generalist". */
export function twoPositions(title: string): { own: string; intern: string } | null {
  const at = title.indexOf(' + Intern ');
  return at < 0 ? null : { own: title.slice(0, at), intern: title.slice(at + 3) };
}

/** Whole days from start to end, both included; 0 when the dates are not in order. */
export function leaveDays(start: string, end: string): number {
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1;
  return days > 0 ? days : 0;
}

/** What other people sent in: what still waits, oldest first, and what was decided, newest first. */
export function reviewQueue(tasks: WorkTaskRecord[], leaves: WorkLeaveRequestRecord[], userId?: string | null) {
  const othersTasks = tasks.filter((t) => t.submitted_by !== userId);
  const othersLeaves = leaves.filter((l) => l.requester_id !== userId && l.status !== 'cancelled');
  const open = (t: WorkTaskRecord) => t.status === 'submitted' || t.status === 'in_review';
  const oldest = <T extends { created_at: string }>(rows: T[]) => rows.sort((a, b) => a.created_at.localeCompare(b.created_at));
  return {
    tasks: oldest(othersTasks.filter(open)),
    leaves: oldest(othersLeaves.filter((l) => l.status === 'pending')),
    decidedTasks: othersTasks.filter((t) => !open(t)).slice(0, 20),
    decidedLeaves: othersLeaves.filter((l) => l.status !== 'pending').slice(0, 20),
  };
}

/** The weeks of a month (YYYY-MM), Sunday first; null outside the month. */
export function monthGrid(month: string): (string | null)[] {
  const [y, m] = month.split('-').map(Number);
  const cells: (string | null)[] = Array(new Date(Date.UTC(y, m - 1, 1)).getUTCDay()).fill(null);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  for (let d = 1; d <= count; d += 1) cells.push(`${month}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  return cells;
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/** A YYYY-MM-DD day in words. Read as UTC, because a day has no time zone. */
export function formatDay(day: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
}

export function formatRange(start: string, end: string): string {
  return start === end ? formatDay(start) : `${formatDay(start)} – ${formatDay(end)}`;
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
  reviewNote: string,
  userId: string | null | undefined,
  nowIso: string
): WorkTaskRecord[] {
  return workTasks.map((t) =>
    t.id === taskId
      ? {
          ...t,
          status: nextStatus,
          review_note: reviewNote,
          reviewed_by: userId || 'reviewer',
          reviewed_at: nowIso,
          updated_at: nowIso,
        }
      : t
  );
}
