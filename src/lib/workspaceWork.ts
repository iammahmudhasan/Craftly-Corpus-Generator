// Pure Node-safe re-export barrel; implementation lives in src/features/workspace/
export {
  MAX_WORK_ATTACHMENT_BYTES,
  MAX_WORK_ATTACHMENT_COUNT,
  WORK_ATTACHMENTS_BUCKET,
  WORK_ATTENDANCE_STATUS_OPTIONS,
  WORK_LEAVE_TYPE_OPTIONS,
  WORK_TABS,
  WORK_TASK_STATUS_OPTIONS,
} from '../features/workspace/workspace.constants';
export { buildWorkAttachmentStoragePath, sanitizeWorkAttachmentFilename } from '../features/workspace/workAttachment.model';
export {
  formatWorkDateKey,
  formatWorkLeaveStatusLabel,
  formatWorkLeaveTypeLabel,
  formatWorkTaskStatusLabel,
  getTodayDateKey,
  readWorkWorkspaceCache,
  validateLeaveRequest,
  validateWorkTaskSubmission,
  writeWorkWorkspaceCache,
} from '../features/workspace/workspace.model';
export { mergeWorkIntoHomeMetrics } from '../features/workspace/workspaceMetrics.model';
export type {
  CachedWorkWorkspaceState,
  UnifiedHomeWorkMetrics,
  UploadDay,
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
