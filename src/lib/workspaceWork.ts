// Pure Node-safe re-export barrel; implementation lives in src/features/workspace/
export {
  MAX_WORK_ATTACHMENT_BYTES,
  MAX_WORK_ATTACHMENT_COUNT,
  WORK_ACTIONS_NAV,
  WORK_ATTACHMENTS_BUCKET,
  WORK_ATTENDANCE_STATUS_OPTIONS,
  WORK_LEAVE_TYPE_OPTIONS,
  WORK_RECORDS_NAV,
  WORK_TASK_STATUS_OPTIONS,
} from '../features/workspace/workspace.constants';
export {
  buildWorkAttachmentStoragePath,
  formatWorkDateKey,
  formatWorkLeaveStatusLabel,
  formatWorkLeaveTypeLabel,
  formatWorkTaskStatusLabel,
  getTodayDateKey,
  readWorkWorkspaceCache,
  sanitizeWorkAttachmentFilename,
  validateLeaveRequest,
  validateWorkTaskSubmission,
  writeWorkWorkspaceCache,
} from '../features/workspace/workspace.model';
export { mergeWorkIntoHomeMetrics } from '../features/workspace/workspaceMetrics.model';
export type {
  CachedWorkWorkspaceState,
  UnifiedHomeWorkMetrics,
  WorkAttachmentMeta,
  WorkAttendanceRecord,
  WorkAttendanceStatus,
  WorkLeaveRequestRecord,
  WorkLeaveStatus,
  WorkLeaveType,
  WorkNavItem,
  WorkNavTabId,
  WorkTaskRecord,
  WorkTaskStatus,
} from '../features/workspace/workspace.types';
