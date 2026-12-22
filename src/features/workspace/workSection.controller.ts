import { useMemo, useRef, useState } from 'react';
import { resolveDepartmentAccess } from '../../lib/workspaceDepartments';
import type { WorkspaceUploadSummaryRow } from '../../lib/workspaceNav';
import {
  getTodayDateKey,
  mergeWorkIntoHomeMetrics,
  validateWorkTaskSubmission,
  type WorkAttachmentMeta,
  type WorkAttendanceRecord,
  type WorkAttendanceStatus,
  type WorkLeaveRequestRecord,
  type WorkNavTabId,
  type WorkTaskRecord,
  type WorkTaskStatus,
} from '../../lib/workspaceWork';
import type { UserProfile } from '../../types/database';
import { useWorkLeaveController } from './useWorkLeaveController';
import {
  applyTaskStatusUpdate,
  buildLocalAttendanceRecord,
  buildLocalWorkTaskRecord,
  canReviewWork,
  filterVisibleWorkTasks,
  generateWorkRecordId,
  upsertLocalAttendanceList,
} from './workSection.model';
import {
  createWorkAttachmentSignedUrl,
  persistWorkAttendanceRecord,
  persistWorkTaskRecord,
  persistWorkTaskStatusUpdate,
  uploadWorkTaskAttachments,
} from './workSection.service';
import type { WorkSectionBanner } from './workSection.types';

export interface UseWorkSectionControllerParams {
  rows: WorkspaceUploadSummaryRow[];
  isAdmin: boolean;
  displayName: string;
  userId?: string | null;
  profile?: UserProfile | null;
  workTasks: WorkTaskRecord[];
  attendanceRecords: WorkAttendanceRecord[];
  leaveRequests: WorkLeaveRequestRecord[];
  onWorkTasksChange?: (next: WorkTaskRecord[]) => void;
  onWorkAttendanceChange?: (next: WorkAttendanceRecord[]) => void;
  onWorkLeavesChange?: (next: WorkLeaveRequestRecord[]) => void;
}

export function useWorkSectionController({
  rows,
  isAdmin,
  displayName,
  userId,
  profile,
  workTasks,
  attendanceRecords,
  leaveRequests,
  onWorkTasksChange,
  onWorkAttendanceChange,
  onWorkLeavesChange,
}: UseWorkSectionControllerParams) {
  const access = useMemo(
    () =>
      resolveDepartmentAccess({
        profile,
        isAdmin,
        displayName,
      }),
    [profile, isAdmin, displayName]
  );

  const [activeTab, setActiveTab] = useState<WorkNavTabId>('submit-task');

  const [taskNotes, setTaskNotes] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [submittingTask, setSubmittingTask] = useState(false);
  const [taskBanner, setTaskBanner] = useState<WorkSectionBanner | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const todayKey = getTodayDateKey();
  const leaveCtrl = useWorkLeaveController({
    todayKey,
    userId,
    displayName,
    departmentId: access.assignedDepartment,
    leaveRequests,
    onWorkLeavesChange,
  });

  const [attendanceStatus, setAttendanceStatus] = useState<WorkAttendanceStatus>('present');
  const [attendanceNote, setAttendanceNote] = useState('');
  const [markingAttendance, setMarkingAttendance] = useState(false);
  const [attendanceBanner, setAttendanceBanner] = useState<WorkSectionBanner | null>(null);

  const [taskScopeFilter, setTaskScopeFilter] = useState<'mine' | 'all'>('mine');
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);

  const unified = useMemo(
    () =>
      mergeWorkIntoHomeMetrics({
        uploadRows: rows,
        workTasks,
        attendanceRecords,
        currentUserId: userId,
      }),
    [rows, workTasks, attendanceRecords, userId]
  );

  const myTodayAttendance = useMemo(
    () =>
      attendanceRecords.find(
        (rec) => (!userId || rec.user_id === userId) && rec.attendance_date === todayKey
      ) ?? null,
    [attendanceRecords, userId, todayKey]
  );

  const isMarkedToday = Boolean(myTodayAttendance);
  const canReviewTeamWork = canReviewWork(access);

  const visibleTasks = useMemo(
    () => filterVisibleWorkTasks(workTasks, canReviewTeamWork, taskScopeFilter, userId),
    [workTasks, canReviewTeamWork, taskScopeFilter, userId]
  );

  const markAttendanceRecord = async (
    nextStatus: WorkAttendanceStatus,
    nextNote: string,
    silent = false
  ): Promise<boolean> => {
    const nowIso = new Date().toISOString();
    const deptId = access.assignedDepartment;
    const trimmedNote = nextNote.trim();
    const localRecord = buildLocalAttendanceRecord({
      existingId: myTodayAttendance?.id,
      userId,
      displayName,
      departmentId: deptId,
      todayKey,
      status: nextStatus,
      trimmedNote,
      nowIso,
    });

    try {
      const persisted = await persistWorkAttendanceRecord({
        localRecord,
        userId,
        displayName,
        departmentId: deptId,
        todayKey,
        nextStatus,
        trimmedNote,
        nowIso,
      });

      onWorkAttendanceChange?.(upsertLocalAttendanceList(attendanceRecords, persisted));
      if (!silent) {
        setAttendanceBanner({ kind: 'ok', text: `Attendance marked for ${todayKey}.` });
      }
      return true;
    } catch (err) {
      if (!silent) {
        setAttendanceBanner({
          kind: 'err',
          text: err instanceof Error ? err.message : 'Unable to mark attendance.',
        });
      }
      return false;
    }
  };

  const handleTaskFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const incoming = Array.from(e.target.files ?? []);
    if (incoming.length === 0) return;
    setTaskBanner(null);
    setSelectedFiles((prev) => [...prev, ...incoming].slice(0, 5));
    e.target.value = '';
  };

  const handleSubmitTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingTask) return;
    setTaskBanner(null);

    const validationError = validateWorkTaskSubmission({
      notes: taskNotes,
      files: selectedFiles,
    });
    if (validationError) {
      setTaskBanner({ kind: 'err', text: validationError });
      return;
    }

    setSubmittingTask(true);
    const taskId = generateWorkRecordId('task');
    const nowIso = new Date().toISOString();
    const deptId = access.assignedDepartment;
    const trimmedNotes = taskNotes.trim();

    try {
      const uploadedAttachments = await uploadWorkTaskAttachments({
        userId,
        taskId,
        files: selectedFiles,
      });

      const localTask = buildLocalWorkTaskRecord({
        taskId,
        userId,
        displayName,
        departmentId: deptId,
        trimmedNotes,
        attachments: uploadedAttachments,
        nowIso,
      });

      const persisted = await persistWorkTaskRecord({
        localTask,
        userId,
        taskId,
        displayName,
        departmentId: deptId,
        trimmedNotes,
        uploadedAttachments,
      });

      onWorkTasksChange?.([persisted, ...workTasks]);
      if (!isMarkedToday) {
        await markAttendanceRecord('present', 'Marked automatically via task submission', true);
      }
      setTaskNotes('');
      setSelectedFiles([]);
      setTaskBanner({
        kind: 'ok',
        text: 'Task submitted and synced with your Home & Work records.',
      });
    } catch (err) {
      setTaskBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit task.',
      });
    } finally {
      setSubmittingTask(false);
    }
  };

  const handleUpdateTaskStatus = async (taskId: string, nextStatus: WorkTaskStatus) => {
    setUpdatingTaskId(taskId);
    const nowIso = new Date().toISOString();
    try {
      await persistWorkTaskStatusUpdate({ taskId, nextStatus, userId, nowIso });
      onWorkTasksChange?.(applyTaskStatusUpdate(workTasks, taskId, nextStatus, userId, nowIso));
    } catch {
      // Ignore transient UI error
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const handleDownloadWorkAttachment = async (attachment: WorkAttachmentMeta) => {
    if (!attachment.storage_path) return;
    const signedUrl = await createWorkAttachmentSignedUrl(attachment.storage_path);
    if (signedUrl && typeof window !== 'undefined') {
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const handleMarkAttendanceClick = async () => {
    setMarkingAttendance(true);
    await markAttendanceRecord(attendanceStatus, attendanceNote);
    setMarkingAttendance(false);
  };

  return {
    activeTab,
    setActiveTab,
    todayKey,
    taskNotes,
    setTaskNotes: (next: string) => {
      setTaskNotes(next);
      if (taskBanner) setTaskBanner(null);
    },
    selectedFiles,
    submittingTask,
    taskBanner,
    dismissTaskBanner: () => setTaskBanner(null),
    fileInputRef,
    handleTaskFilesSelected,
    removeSelectedFile: (index: number) =>
      setSelectedFiles((prev) => prev.filter((_, i) => i !== index)),
    handleSubmitTask,
    ...leaveCtrl,
    attendanceStatus,
    setAttendanceStatus,
    attendanceNote,
    setAttendanceNote,
    markingAttendance,
    attendanceBanner,
    handleMarkAttendanceClick,
    taskScopeFilter,
    setTaskScopeFilter,
    updatingTaskId,
    handleUpdateTaskStatus,
    handleDownloadWorkAttachment,
    unified,
    myTodayAttendance,
    isMarkedToday,
    canReviewTeamWork,
    visibleTasks,
  };
}
