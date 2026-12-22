import type {
  WorkAttendanceStatus,
  WorkLeaveType,
  WorkNavItem,
  WorkTaskStatus,
} from './workspace.types';

/** The tabs of Work, in order. Review is only there for people who decide for others. */
export const WORK_TABS: readonly WorkNavItem[] = [
  { id: 'submit', label: 'Submit' },
  { id: 'my-work', label: 'My work' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'leave', label: 'Leave' },
  { id: 'review', label: 'Review' },
] as const;

export const WORK_LEAVE_TYPE_OPTIONS: readonly { id: WorkLeaveType; label: string }[] = [
  { id: 'casual', label: 'Casual' },
  { id: 'sick', label: 'Sick' },
  { id: 'annual', label: 'Annual' },
  { id: 'unpaid', label: 'Unpaid' },
] as const;

export const WORK_ATTENDANCE_STATUS_OPTIONS: readonly { id: WorkAttendanceStatus; label: string }[] = [
  { id: 'present', label: 'Present' },
  { id: 'remote', label: 'Remote' },
  { id: 'half_day', label: 'Half day' },
] as const;

export const WORK_TASK_STATUS_OPTIONS: readonly { id: WorkTaskStatus; label: string }[] = [
  { id: 'submitted', label: 'Submitted' },
  { id: 'in_review', label: 'In review' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'needs_revision', label: 'Needs changes' },
] as const;

export const MAX_WORK_ATTACHMENT_BYTES = 15 * 1024 * 1024;
export const MAX_WORK_ATTACHMENT_COUNT = 5;
export const WORK_ATTACHMENTS_BUCKET = 'work-attachments';
export const WORK_CACHE_PREFIX = 'craftly_work_cache_v1_';
