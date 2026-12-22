import type {
  WorkAttachmentMeta,
  WorkAttendanceRecord,
  WorkAttendanceStatus,
  WorkLeaveRequestRecord,
  WorkLeaveType,
  WorkNavTabId,
  WorkTaskRecord,
  WorkTaskStatus,
} from '../../lib/workspaceWork';

export interface WorkSectionLabels {
  subtitle: string;
  actionsHeading: string;
  myRecordsHeading: string;
  submitTaskHeading: string;
  requestLeaveHeading: string;
  attendanceMarkedHeading: string;
  taskHistoryHeading: string;
  attendanceHistoryHeading: string;
  uploadFilesLabel: string;
}

export interface WorkSectionBanner {
  kind: 'ok' | 'err';
  text: string;
}

export interface WorkUnifiedMetrics {
  totalAttendanceDays: number;
  totalTaskDays: number;
  currentStreakDays: number;
  attendanceHistoryEntries: Array<{
    dateKey: string;
    detail: string;
    source: string;
    statusLabel: string;
  }>;
}

export interface WorkSubmitTaskPaneProps {
  heading: string;
  uploadFilesLabel: string;
  taskNotes: string;
  selectedFiles: File[];
  submittingTask: boolean;
  taskBanner: WorkSectionBanner | null;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onNotesChange: (next: string) => void;
  onFilesSelected: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveFile: (index: number) => void;
  onSubmit: (e: React.FormEvent) => void;
  onDismissBanner: () => void;
}

export interface WorkLeavePaneProps {
  heading: string;
  leaveType: WorkLeaveType;
  leaveStartDate: string;
  leaveEndDate: string;
  leaveReason: string;
  submittingLeave: boolean;
  leaveBanner: WorkSectionBanner | null;
  leaveRequests: WorkLeaveRequestRecord[];
  userId?: string | null;
  canReviewTeamWork: boolean;
  updatingLeaveId: string | null;
  onLeaveTypeChange: (next: WorkLeaveType) => void;
  onLeaveStartDateChange: (next: string) => void;
  onLeaveEndDateChange: (next: string) => void;
  onLeaveReasonChange: (next: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onUpdateLeaveStatus: (
    leaveId: string,
    nextStatus: 'approved' | 'declined' | 'cancelled'
  ) => void;
}

export interface WorkHistoryPaneProps {
  activeTab: Extract<
    WorkNavTabId,
    'attendance-marked' | 'task-history' | 'attendance-history'
  >;
  labels: WorkSectionLabels;
  todayKey: string;
  isMarkedToday: boolean;
  myTodayAttendance: WorkAttendanceRecord | null;
  attendanceStatus: WorkAttendanceStatus;
  attendanceNote: string;
  markingAttendance: boolean;
  attendanceBanner: WorkSectionBanner | null;
  canReviewTeamWork: boolean;
  userId?: string | null;
  taskScopeFilter: 'mine' | 'all';
  visibleTasks: WorkTaskRecord[];
  updatingTaskId: string | null;
  unified: WorkUnifiedMetrics;
  onAttendanceStatusChange: (next: WorkAttendanceStatus) => void;
  onAttendanceNoteChange: (next: string) => void;
  onMarkAttendance: () => void;
  onTaskScopeFilterChange: (scope: 'mine' | 'all') => void;
  onUpdateTaskStatus: (taskId: string, nextStatus: WorkTaskStatus) => void;
  onDownloadAttachment: (attachment: WorkAttachmentMeta) => void;
}
