import {
  MAX_WORK_ATTACHMENT_BYTES,
  MAX_WORK_ATTACHMENT_COUNT,
  WORK_CACHE_PREFIX,
  WORK_LEAVE_TYPE_OPTIONS,
  WORK_TASK_STATUS_OPTIONS,
} from './workspace.constants';
import type {
  CachedWorkWorkspaceState,
  WorkLeaveRequestRecord,
  WorkLeaveStatus,
  WorkLeaveType,
  WorkTaskStatus,
} from './workspace.types';

/** Returns a YYYY-MM-DD local date key for the given timestamp. */
export function getTodayDateKey(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Parses an ISO timestamp or date string into YYYY-MM-DD. */
export function formatWorkDateKey(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '';
  const trimmed = isoOrDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return '';
  return getTodayDateKey(ms);
}

/** Sanitizes attachment filenames before constructing storage object paths. */
export function sanitizeWorkAttachmentFilename(name: string): string {
  const cleaned = String(name || 'attachment')
    .replace(/[/\\]+/g, '_')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned.slice(0, 120) || 'attachment';
}

/** Builds a user/task-scoped storage object path for work attachments. */
export function buildWorkAttachmentStoragePath(
  userId: string,
  taskId: string,
  filename: string
): string {
  return `${userId}/${taskId}/${sanitizeWorkAttachmentFilename(filename)}`;
}

/** Validates work task notes and uploaded attachment limits. */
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

/** Validates leave start/end date order and reason length. */
export function validateLeaveRequest(options: {
  startDate: string;
  endDate: string;
  reason: string;
  /** The member's own requests: two for the same days would both have to be decided. */
  existing?: ReadonlyArray<Pick<WorkLeaveRequestRecord, 'start_date' | 'end_date' | 'status'>>;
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
  const clash = options.existing?.find(
    (r) => (r.status === 'pending' || r.status === 'approved') && r.start_date <= end && r.end_date >= start
  );
  if (clash) {
    return `You already have ${clash.status === 'approved' ? 'approved' : 'waiting'} leave on some of these days.`;
  }
  return null;
}

/** Formats a task status code into its display label. */
export function formatWorkTaskStatusLabel(status: WorkTaskStatus): string {
  const found = WORK_TASK_STATUS_OPTIONS.find((s) => s.id === status);
  return found ? found.label : status;
}

/** Formats a leave status code into its display label. */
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

/** Formats a leave type identifier into its display label. */
export function formatWorkLeaveTypeLabel(leaveType: WorkLeaveType): string {
  const found = WORK_LEAVE_TYPE_OPTIONS.find((t) => t.id === leaveType);
  return found ? found.label : leaveType;
}

/** Reads L1 localStorage work cache for fast initial workspace paint. */
export function readWorkWorkspaceCache(userId: string | null | undefined): CachedWorkWorkspaceState {
  if (!userId || typeof window === 'undefined') {
    return { tasks: [], attendance: [], leaves: [], known: false };
  }
  try {
    const raw = window.localStorage.getItem(`${WORK_CACHE_PREFIX}${userId}`);
    if (!raw) return { tasks: [], attendance: [], leaves: [], known: false };
    const parsed = JSON.parse(raw) as Partial<CachedWorkWorkspaceState>;
    return {
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
      leaves: Array.isArray(parsed.leaves) ? parsed.leaves : [],
      uploadDays: Array.isArray(parsed.uploadDays) ? parsed.uploadDays : undefined,
      // Kept by an older version: something in it means that it was read.
      known: parsed.known ?? Boolean(parsed.tasks?.length || parsed.attendance?.length),
    };
  } catch {
    return { tasks: [], attendance: [], leaves: [], known: false };
  }
}

/** Persists bounded L1 work workspace state in localStorage. */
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
        attendance: state.attendance.slice(0, 400),
        leaves: state.leaves.slice(0, 60),
        uploadDays: state.uploadDays,
        known: state.known,
      })
    );
  } catch {
    // Ignore quota errors
  }
}

/** Friday, the weekly day off of the company. Takes a day as YYYY-MM-DD. */
export function isDayOff(day: string): boolean {
  return new Date(`${day}T00:00:00Z`).getUTCDay() === 5;
}
