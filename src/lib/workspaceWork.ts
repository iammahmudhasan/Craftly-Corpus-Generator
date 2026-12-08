import type { DepartmentId } from '../types/database';
import {
  buildAttendanceSummary,
  buildPerformanceMetrics,
  type PerformanceGraphPoint,
  type WorkspaceUploadSummaryRow,
} from './workspaceNav';

export type WorkNavTabId =
  | 'submit-task'
  | 'request-leave'
  | 'attendance-marked'
  | 'task-history'
  | 'attendance-history';

export interface WorkNavItem {
  id: WorkNavTabId;
  label: string;
}

export const WORK_ACTIONS_NAV: readonly WorkNavItem[] = [
  { id: 'submit-task', label: 'Submit Task' },
  { id: 'request-leave', label: 'Request Leave' },
] as const;

export const WORK_RECORDS_NAV: readonly WorkNavItem[] = [
  { id: 'attendance-marked', label: 'Attendance Marked' },
  { id: 'task-history', label: 'Task History' },
  { id: 'attendance-history', label: 'Attendance History' },
] as const;

export type WorkTaskStatus = 'submitted' | 'in_review' | 'accepted' | 'needs_revision';
export type WorkAttendanceStatus = 'present' | 'remote' | 'half_day';
export type WorkLeaveType = 'casual' | 'sick' | 'annual' | 'unpaid';
export type WorkLeaveStatus = 'pending' | 'approved' | 'declined' | 'cancelled';

export interface WorkAttachmentMeta {
  name: string;
  size_bytes: number;
  mime_type: string;
  storage_path?: string | null;
}

export interface WorkTaskRecord {
  id: string;
  submitted_by: string;
  submitter_name: string;
  department_id: DepartmentId;
  notes: string;
  attachments: WorkAttachmentMeta[];
  status: WorkTaskStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkAttendanceRecord {
  id: string;
  user_id: string;
  user_name: string;
  department_id: DepartmentId;
  attendance_date: string;
  status: WorkAttendanceStatus;
  note: string;
  marked_at: string;
}

export interface WorkLeaveRequestRecord {
  id: string;
  requester_id: string;
  requester_name: string;
  department_id: DepartmentId;
  leave_type: WorkLeaveType;
  start_date: string;
  end_date: string;
  reason: string;
  status: WorkLeaveStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export const WORK_LEAVE_TYPE_OPTIONS: readonly { id: WorkLeaveType; label: string }[] = [
  { id: 'casual', label: 'Casual Leave' },
  { id: 'sick', label: 'Sick Leave' },
  { id: 'annual', label: 'Annual Leave' },
  { id: 'unpaid', label: 'Unpaid Leave' },
] as const;

export const WORK_ATTENDANCE_STATUS_OPTIONS: readonly { id: WorkAttendanceStatus; label: string }[] = [
  { id: 'present', label: 'Present' },
  { id: 'remote', label: 'Remote' },
  { id: 'half_day', label: 'Half Day' },
] as const;

export const WORK_TASK_STATUS_OPTIONS: readonly { id: WorkTaskStatus; label: string }[] = [
  { id: 'submitted', label: 'Submitted' },
  { id: 'in_review', label: 'In Review' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'needs_revision', label: 'Needs Revision' },
] as const;

export const MAX_WORK_ATTACHMENT_BYTES = 15 * 1024 * 1024;
export const MAX_WORK_ATTACHMENT_COUNT = 5;
export const WORK_ATTACHMENTS_BUCKET = 'work-attachments';

const WORK_CACHE_PREFIX = 'craftly_work_cache_v1_';

export interface CachedWorkWorkspaceState {
  tasks: WorkTaskRecord[];
  attendance: WorkAttendanceRecord[];
  leaves: WorkLeaveRequestRecord[];
}

export function getTodayDateKey(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatWorkDateKey(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '';
  const trimmed = isoOrDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return '';
  return getTodayDateKey(ms);
}

export function sanitizeWorkAttachmentFilename(name: string): string {
  const cleaned = String(name || 'attachment')
    .replace(/[/\\]+/g, '_')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned.slice(0, 120) || 'attachment';
}

export function buildWorkAttachmentStoragePath(
  userId: string,
  taskId: string,
  filename: string
): string {
  return `${userId}/${taskId}/${sanitizeWorkAttachmentFilename(filename)}`;
}

export function validateWorkTaskSubmission(options: {
  notes: string;
  files: ReadonlyArray<{ name: string; size: number }>;
}): string | null {
  const trimmedNotes = String(options.notes || '').trim();
  if (!trimmedNotes && options.files.length === 0) {
    return 'Enter task notes or attach at least one file before submitting.';
  }
  if (trimmedNotes.length > 5000) {
    return 'Task notes cannot exceed 5,000 characters.';
  }
  if (options.files.length > MAX_WORK_ATTACHMENT_COUNT) {
    return `Attach at most ${MAX_WORK_ATTACHMENT_COUNT} files per submission.`;
  }
  for (const file of options.files) {
    if (file.size <= 0) {
      return `Attachment "${file.name}" is empty.`;
    }
    if (file.size > MAX_WORK_ATTACHMENT_BYTES) {
      return `Attachment "${file.name}" exceeds the 15 MB limit.`;
    }
  }
  return null;
}

export function validateLeaveRequest(options: {
  startDate: string;
  endDate: string;
  reason: string;
}): string | null {
  const start = String(options.startDate || '').trim();
  const end = String(options.endDate || '').trim();
  const reason = String(options.reason || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
    return 'Select valid start and end dates.';
  }
  if (end < start) {
    return 'End date must be on or after the start date.';
  }
  if (reason.length < 3) {
    return 'Please enter a short reason for your leave request.';
  }
  if (reason.length > 2000) {
    return 'Leave reason cannot exceed 2,000 characters.';
  }
  return null;
}

export function formatWorkTaskStatusLabel(status: WorkTaskStatus): string {
  const found = WORK_TASK_STATUS_OPTIONS.find((s) => s.id === status);
  return found ? found.label : status;
}

export function formatWorkLeaveStatusLabel(status: WorkLeaveStatus): string {
  switch (status) {
    case 'approved':
      return 'Approved';
    case 'declined':
      return 'Declined';
    case 'cancelled':
      return 'Cancelled';
    default:
      return 'Pending';
  }
}

export function formatWorkLeaveTypeLabel(leaveType: WorkLeaveType): string {
  const found = WORK_LEAVE_TYPE_OPTIONS.find((t) => t.id === leaveType);
  return found ? found.label : leaveType;
}

export function readWorkWorkspaceCache(userId: string | null | undefined): CachedWorkWorkspaceState {
  if (!userId || typeof window === 'undefined') {
    return { tasks: [], attendance: [], leaves: [] };
  }
  try {
    const raw = window.localStorage.getItem(`${WORK_CACHE_PREFIX}${userId}`);
    if (!raw) return { tasks: [], attendance: [], leaves: [] };
    const parsed = JSON.parse(raw) as Partial<CachedWorkWorkspaceState>;
    return {
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
      leaves: Array.isArray(parsed.leaves) ? parsed.leaves : [],
    };
  } catch {
    return { tasks: [], attendance: [], leaves: [] };
  }
}

export function writeWorkWorkspaceCache(
  userId: string | null | undefined,
  state: CachedWorkWorkspaceState
): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${WORK_CACHE_PREFIX}${userId}`,
      JSON.stringify({
        tasks: state.tasks.slice(0, 120),
        attendance: state.attendance.slice(0, 120),
        leaves: state.leaves.slice(0, 60),
      })
    );
  } catch {
    // Ignore quota errors
  }
}

export interface UnifiedHomeWorkMetrics {
  totalAttendanceDays: number;
  totalTaskDays: number;
  performanceSignalPct: number;
  activeDays30Count: number;
  currentStreakDays: number;
  completionRatePct: number;
  totalActiveUploads: number;
  totalSubmittedTasks: number;
  acceptedTasksCount: number;
  series: PerformanceGraphPoint[];
  attendanceHistoryEntries: Array<{
    dateKey: string;
    source: 'Check-In + Work' | 'Check-In' | 'Corpus / Task';
    statusLabel: string;
    detail: string;
  }>;
}

export function mergeWorkIntoHomeMetrics(options: {
  uploadRows: WorkspaceUploadSummaryRow[];
  workTasks: WorkTaskRecord[];
  attendanceRecords: WorkAttendanceRecord[];
  currentUserId?: string | null;
  nowMs?: number;
}): UnifiedHomeWorkMetrics {
  const nowMs = options.nowMs ?? Date.now();
  const baseMetrics = buildPerformanceMetrics(options.uploadRows, { nowMs });
  const baseAttendance14 = buildAttendanceSummary(options.uploadRows, { days: 14, nowMs });
  const baseAttendance30 = buildAttendanceSummary(options.uploadRows, { days: 30, nowMs });

  const scopedTasks = options.currentUserId
    ? options.workTasks.filter((t) => t.submitted_by === options.currentUserId)
    : options.workTasks;
  const scopedAttendance = options.currentUserId
    ? options.attendanceRecords.filter((a) => a.user_id === options.currentUserId)
    : options.attendanceRecords;

  type AttendanceDayBucketEntry = {
    hasCheckIn: boolean;
    checkInStatus?: WorkAttendanceStatus;
    checkInNote?: string;
    taskCount: number;
    uploadCount: number;
  };
  const attendanceDayMap = new Map<string, AttendanceDayBucketEntry>();

  const ensureDay = (dateKey: string): AttendanceDayBucketEntry => {
    const existing = attendanceDayMap.get(dateKey);
    if (existing) return existing;
    const fresh: AttendanceDayBucketEntry = { hasCheckIn: false, taskCount: 0, uploadCount: 0 };
    attendanceDayMap.set(dateKey, fresh);
    return fresh;
  };

  for (const row of options.uploadRows) {
    if (row.is_trashed || row.status === 'failed') continue;
    const dk = formatWorkDateKey(row.created_at);
    if (!dk) continue;
    ensureDay(dk).uploadCount += 1;
  }

  const taskDaysSet = new Set<string>();
  for (const row of options.uploadRows) {
    if (row.is_trashed || row.status === 'failed') continue;
    const ts = String(row.training_status || '').toLowerCase();
    const qs = String(row.quality_status || '').toLowerCase();
    const st = String(row.status || '').toLowerCase();
    if (st === 'completed' || ts === 'completed' || qs === 'quality_passed') {
      const dk = formatWorkDateKey(row.created_at);
      if (dk) taskDaysSet.add(dk);
    }
  }

  let acceptedTasksCount = 0;
  for (const task of scopedTasks) {
    const dk = formatWorkDateKey(task.created_at);
    if (dk) {
      ensureDay(dk).taskCount += 1;
      if (task.status !== 'needs_revision') {
        taskDaysSet.add(dk);
      }
    }
    if (task.status === 'accepted') {
      acceptedTasksCount += 1;
    }
  }

  for (const att of scopedAttendance) {
    const dk = formatWorkDateKey(att.attendance_date);
    if (!dk) continue;
    const day = ensureDay(dk);
    day.hasCheckIn = true;
    day.checkInStatus = att.status;
    day.checkInNote = att.note;
  }

  // Recompute unified 14-day graph & 30-day streak
  const msPerDay = 86_400_000;
  let activeDays30Count = 0;
  for (let i = 29; i >= 0; i -= 1) {
    const dk = getTodayDateKey(nowMs - i * msPerDay);
    if (attendanceDayMap.has(dk)) activeDays30Count += 1;
  }

  const last14Keys: string[] = [];
  for (let i = 13; i >= 0; i -= 1) {
    last14Keys.push(getTodayDateKey(nowMs - i * msPerDay));
  }
  const counts14 = last14Keys.map((dk) => {
    const entry = attendanceDayMap.get(dk);
    return entry ? entry.uploadCount + entry.taskCount + (entry.hasCheckIn ? 1 : 0) : 0;
  });
  const active14Days = counts14.filter((c) => c > 0).length;
  const maxDailyCount = Math.max(1, ...counts14);
  const totalCombinedWork = baseMetrics.totalActive + scopedTasks.length + scopedAttendance.length;

  const series: PerformanceGraphPoint[] = last14Keys.map((dk, idx) => {
    const count = counts14[idx];
    const hasVerified = taskDaysSet.has(dk);
    const activityRatio = count / maxDailyCount;
    const verifiedBonus = hasVerified ? 15 : 0;
    const rawSignal =
      totalCombinedWork === 0
        ? baseAttendance14.buckets[idx]
          ? baseMetrics.series[idx]?.signal ?? 50
          : 50
        : Math.min(96, Math.max(18, Math.round(35 + activityRatio * 48 + verifiedBonus)));
    return {
      dateKey: dk,
      signal: rawSignal,
      count,
    };
  });

  // Current streak across the last 30 days
  let currentStreakDays = 0;
  for (let i = 0; i < 30; i += 1) {
    const dk = getTodayDateKey(nowMs - i * msPerDay);
    if (attendanceDayMap.has(dk)) {
      currentStreakDays += 1;
    } else if (i > 0) {
      break;
    }
  }

  const activeDayRatio = Math.min(1, Math.max(active14Days, baseAttendance14.activeDaysCount) / 14);
  const completedCombined = baseMetrics.completedCount + scopedTasks.length;
  const totalTasksAndUploads = baseMetrics.totalActive + scopedTasks.length;
  const taskRatio =
    totalTasksAndUploads > 0
      ? (completedCombined + baseMetrics.inTrainingCount * 0.5) / totalTasksAndUploads
      : scopedAttendance.length > 0
      ? 0.65
      : 0;

  const performanceSignalPct =
    totalCombinedWork === 0
      ? 0
      : Math.min(100, Math.max(12, Math.round(activeDayRatio * 45 + taskRatio * 55)));

  const attendanceHistoryEntries = Array.from(attendanceDayMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 45)
    .map(([dateKey, info]) => {
      const hasActivity = info.uploadCount + info.taskCount > 0;
      const source: 'Check-In + Work' | 'Check-In' | 'Corpus / Task' =
        info.hasCheckIn && hasActivity
          ? 'Check-In + Work'
          : info.hasCheckIn
          ? 'Check-In'
          : 'Corpus / Task';
      const statusLabel = info.checkInStatus
        ? info.checkInStatus === 'remote'
          ? 'Remote'
          : info.checkInStatus === 'half_day'
          ? 'Half Day'
          : 'Present'
        : 'Active';
      const parts: string[] = [];
      if (info.hasCheckIn) {
        parts.push(info.checkInNote?.trim() || 'Daily attendance marked');
      }
      if (info.taskCount > 0) {
        parts.push(`${info.taskCount} task submission${info.taskCount === 1 ? '' : 's'}`);
      }
      if (info.uploadCount > 0) {
        parts.push(`${info.uploadCount} corpus upload${info.uploadCount === 1 ? '' : 's'}`);
      }
      return {
        dateKey,
        source,
        statusLabel,
        detail: parts.join(' · ') || 'Workspace activity recorded',
      };
    });

  return {
    totalAttendanceDays: Math.max(attendanceDayMap.size, baseMetrics.distinctActiveDays),
    totalTaskDays: Math.max(taskDaysSet.size, baseMetrics.distinctTaskDays),
    performanceSignalPct:
      scopedTasks.length === 0 && scopedAttendance.length === 0
        ? baseMetrics.performanceSignalPct
        : performanceSignalPct,
    activeDays30Count: Math.max(activeDays30Count, baseAttendance30.activeDaysCount),
    currentStreakDays: Math.max(currentStreakDays, baseAttendance30.currentStreakDays),
    completionRatePct: baseMetrics.completionRatePct,
    totalActiveUploads: baseMetrics.totalActive,
    totalSubmittedTasks: scopedTasks.length,
    acceptedTasksCount,
    series:
      scopedTasks.length === 0 && scopedAttendance.length === 0 ? baseMetrics.series : series,
    attendanceHistoryEntries,
  };
}
