import type { WorkspaceSection, WorkspaceUploadSummaryRow } from '../../lib/workspaceNav';
import type {
  UploadDay,
  WorkAttendanceRecord,
  WorkLeaveRequestRecord,
  WorkTaskRecord,
} from '../../lib/workspaceWork';
import type { UserProfile } from '../../types/database';

/** Changes the newest list: two answers can come back in any order, and a reload can come between. */
export type ListChange<T> = (update: (current: T[]) => T[]) => void;

export interface WorkspaceSectionSharedProps {
  rows: WorkspaceUploadSummaryRow[];
  totalCount: number;
  loading: boolean;
  isAdmin: boolean;
  isResolvingProfile: boolean;
  adminFilterMineOnly: boolean;
  displayName: string;
  roleTitle: string;
  userId?: string | null;
  userEmail?: string | null;
  profile?: UserProfile | null;
  workTasks?: WorkTaskRecord[];
  attendanceRecords?: WorkAttendanceRecord[];
  leaveRequests?: WorkLeaveRequestRecord[];
  uploadDays?: UploadDay[];
  /** False while the three lists above are not here yet; they are empty then, but nobody may say so. */
  workKnown: boolean;
  onWorkTasksChange?: ListChange<WorkTaskRecord>;
  onWorkAttendanceChange?: ListChange<WorkAttendanceRecord>;
  onWorkLeavesChange?: ListChange<WorkLeaveRequestRecord>;
  onNavigateSection: (section: WorkspaceSection) => void;
}

/** Format byte size into compact KB / MB / GB string. */
export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** Resolve role-aware filename for workspace activity rows. */
export function formatRowDisplayFilename(
  row: WorkspaceUploadSummaryRow,
  isAdmin: boolean,
  adminFilterMineOnly: boolean
): string {
  if (isAdmin && !adminFilterMineOnly && typeof row.corpus_seq === 'number' && row.corpus_seq > 0) {
    return `corpus_${String(row.corpus_seq).padStart(6, '0')}.zip`;
  }
  return row.original_filename || 'corpus.zip';
}
