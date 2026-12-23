import type { DepartmentId } from '../../types/database';

export type WorkNavTabId =
  | 'submit'
  | 'my-work'
  | 'attendance'
  | 'leave'
  | 'review';

export interface WorkNavItem {
  id: WorkNavTabId;
  label: string;
}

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
  /** Done in the internship next to the own position (docs/decisions/0034). */
  as_intern?: boolean;
  attachments: WorkAttachmentMeta[];
  status: WorkTaskStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  /** What the reviewer wants changed. Missing in lists cached before it existed. */
  review_note?: string;
  created_at: string;
  updated_at: string;
}

/** One day of the member's own uploads, from my_upload_days. */
export interface UploadDay {
  day: string;
  uploads: number;
  finished: number;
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

export interface CachedWorkWorkspaceState {
  tasks: WorkTaskRecord[];
  attendance: WorkAttendanceRecord[];
  leaves: WorkLeaveRequestRecord[];
  uploadDays?: UploadDay[];
  /** False until the lists were read once: an empty list then means nothing yet. */
  known: boolean;
}

export interface UnifiedHomeWorkMetrics {
  totalAttendanceDays: number;
  totalTaskDays: number;
  activeDays30Count: number;
  currentStreakDays: number;
  completionRatePct: number;
  totalActiveUploads: number;
  totalSubmittedTasks: number;
  acceptedTasksCount: number;
  attendanceHistoryEntries: Array<{
    dateKey: string;
    source: 'Check-In + Work' | 'Check-In' | 'Corpus / Task';
    statusLabel: string;
    detail: string;
  }>;
}
