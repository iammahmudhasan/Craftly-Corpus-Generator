import type {
  WorkAttendanceStatus,
  WorkLeaveType,
  WorkNavItem,
  WorkTaskStatus,
} from './workspace.types';

export const WORK_ACTIONS_NAV: readonly WorkNavItem[] = [
  { id: 'submit-task', label: 'Submit Task' },
  { id: 'request-leave', label: 'Request Leave' },
] as const;

export const WORK_RECORDS_NAV: readonly WorkNavItem[] = [
  { id: 'attendance-marked', label: 'Attendance Marked' },
  { id: 'task-history', label: 'Task History' },
  { id: 'attendance-history', label: 'Attendance History' },
] as const;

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
export const WORK_CACHE_PREFIX = 'craftly_work_cache_v1_';
