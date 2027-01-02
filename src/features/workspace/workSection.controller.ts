import { useMemo, useRef, useState } from 'react';
import { resolveDepartmentAccess } from '../../lib/workspaceDepartments';
import type { WorkspaceUploadSummaryRow } from '../../lib/workspaceNav';
import {
  getTodayDateKey,
  mergeWorkIntoHomeMetrics,
  validateWorkTaskSubmission,
  MAX_WORK_ATTACHMENT_COUNT,
  type UploadDay,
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
  generateWorkRecordId,
  reviewQueue,
  twoPositions,
  upsertLocalAttendanceList,
} from './workSection.model';
import {
  createWorkAttachmentSignedUrl,
  persistWorkAttendanceRecord,
  persistWorkTaskRecord,
  persistWorkTaskStatusUpdate,
  uploadWorkTaskAttachments,
} from './workSection.service';
import { workAttachmentRefusal } from './workAttachment.model';
import type { WorkSectionBanner } from './workSection.types';
import type { ListChange } from './workspaceFormats';

export interface UseWorkSectionControllerParams {
  rows: WorkspaceUploadSummaryRow[];
  displayName: string;
  userId?: string | null;
  profile?: UserProfile | null;
  workTasks: WorkTaskRecord[];
  attendanceRecords: WorkAttendanceRecord[];
  leaveRequests: WorkLeaveRequestRecord[];
  uploadDays?: UploadDay[];
  /** The tab to open with, when another page sent the person here. */
  firstTab?: WorkNavTabId;
  onWorkTasksChange?: ListChange<WorkTaskRecord>;
  onWorkAttendanceChange?: ListChange<WorkAttendanceRecord>;
  onWorkLeavesChange?: ListChange<WorkLeaveRequestRecord>;
}

export function useWorkSectionController({
  rows,
  displayName,
  userId,
  profile,
  workTasks,
  attendanceRecords,
  leaveRequests,
  uploadDays,
  firstTab = 'submit',
  onWorkTasksChange,
  onWorkAttendanceChange,
  onWorkLeavesChange,
}: UseWorkSectionControllerParams) {
  const access = useMemo(
    () => resolveDepartmentAccess({ profile }),
    [profile]
  );

  const [activeTab, setActiveTab] = useState<WorkNavTabId>(firstTab);

  const [taskNotes, setTaskNotes] = useState('');
  const positions = twoPositions(access.positionTitle);
  const [asIntern, setAsIntern] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [submittingTask, setSubmittingTask] = useState(false);
  const [filesSent, setFilesSent] = useState(0);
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

  const [markingAttendance, setMarkingAttendance] = useState(false);
  const [attendanceBanner, setAttendanceBanner] = useState<WorkSectionBanner | null>(null);

  const [reviewBanner, setReviewBanner] = useState<WorkSectionBanner | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);

  const unified = useMemo(
    () =>
      mergeWorkIntoHomeMetrics({
        uploadRows: rows,
        workTasks,
        attendanceRecords,
        currentUserId: userId,
        uploadDays,
      }),
    [rows, workTasks, attendanceRecords, userId, uploadDays]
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

  const myTasks = useMemo(() => workTasks.filter((t) => t.submitted_by === userId), [workTasks, userId]);
  const myLeaves = useMemo(() => leaveRequests.filter((l) => l.requester_id === userId), [leaveRequests, userId]);
  const queue = useMemo(
    () => (canReviewTeamWork ? reviewQueue(workTasks, leaveRequests, userId) : null),
    [canReviewTeamWork, workTasks, leaveRequests, userId]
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

      onWorkAttendanceChange?.((current) => upsertLocalAttendanceList(current, persisted));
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

  const addFiles = (incoming: File[]) => {
    const refused = incoming.map((f) => workAttachmentRefusal(f.name)).find(Boolean);
    const all = [...selectedFiles, ...incoming.filter((f) => !workAttachmentRefusal(f.name))];
    const dropped = all.length - MAX_WORK_ATTACHMENT_COUNT;
    setSelectedFiles(all.slice(0, MAX_WORK_ATTACHMENT_COUNT));
    setTaskBanner(
      refused
        ? { kind: 'err', text: refused }
        : dropped > 0
        ? { kind: 'err', text: `Only ${MAX_WORK_ATTACHMENT_COUNT} files fit in one submission, so ${dropped} ${dropped === 1 ? 'was' : 'were'} left out.` }
        : null
    );
  };

  const handleTaskFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const incoming = Array.from(e.target.files ?? []);
    if (incoming.length === 0) return;
    addFiles(incoming);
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
    setFilesSent(0);
    const taskId = generateWorkRecordId('task');
    const nowIso = new Date().toISOString();
    const deptId = access.assignedDepartment;
    const trimmedNotes = taskNotes.trim();

    try {
      const uploadedAttachments = await uploadWorkTaskAttachments({
        userId,
        taskId,
        files: selectedFiles,
        onProgress: setFilesSent,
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
        asIntern: asIntern && positions !== null,
      });

      onWorkTasksChange?.((current) => [persisted, ...current]);
      if (!isMarkedToday) {
        await markAttendanceRecord('present', 'Marked automatically via task submission', true);
      }
      setTaskNotes('');
      setSelectedFiles([]);
      setTaskBanner({
        kind: 'ok',
        text: isMarkedToday ? 'Submitted. You get a notification when it is reviewed.' : 'Submitted, and you are marked present for today.',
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

  const handleUpdateTaskStatus = async (taskId: string, nextStatus: WorkTaskStatus, reviewNote = ''): Promise<boolean> => {
    setUpdatingTaskId(taskId);
    setReviewBanner(null);
    const nowIso = new Date().toISOString();
    try {
      await persistWorkTaskStatusUpdate({ taskId, nextStatus, reviewNote, userId, nowIso });
      onWorkTasksChange?.((current) => applyTaskStatusUpdate(current, taskId, nextStatus, reviewNote, userId, nowIso));
      return true;
    } catch (err) {
      setReviewBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to save the review.' });
      return false;
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const handleDownloadWorkAttachment = async (attachment: WorkAttachmentMeta) => {
    setDownloadError(null);
    const url = attachment.storage_path
      ? await createWorkAttachmentSignedUrl(attachment.storage_path, attachment.name).catch(() => null)
      : null;
    if (!url) {
      setDownloadError(`"${attachment.name}" could not be opened. Try again in a moment.`);
      return;
    }
    // Not window.open: phones block a window that opens after waiting for the link.
    const link = document.createElement('a');
    link.href = url;
    link.rel = 'noopener';
    link.click();
  };

  const markAttendance = async (status: WorkAttendanceStatus, note: string): Promise<boolean> => {
    setMarkingAttendance(true);
    setAttendanceBanner(null);
    const saved = await markAttendanceRecord(status, note);
    setMarkingAttendance(false);
    return saved;
  };

  return {
    activeTab,
    setActiveTab,
    todayKey,
    positions,
    asIntern,
    setAsIntern,
    taskNotes,
    setTaskNotes: (next: string) => {
      setTaskNotes(next);
      if (taskBanner) setTaskBanner(null);
    },
    selectedFiles,
    addFiles,
    submittingTask,
    filesSent,
    taskBanner,
    dismissTaskBanner: () => setTaskBanner(null),
    fileInputRef,
    handleTaskFilesSelected,
    removeSelectedFile: (index: number) =>
      setSelectedFiles((prev) => prev.filter((_, i) => i !== index)),
    handleSubmitTask,
    ...leaveCtrl,
    markingAttendance,
    attendanceBanner,
    markAttendance,
    reviewBanner,
    downloadError,
    updatingTaskId,
    handleUpdateTaskStatus,
    handleDownloadWorkAttachment,
    unified,
    myTodayAttendance,
    isMarkedToday,
    canReviewTeamWork,
    myTasks,
    myLeaves,
    queue,
  };
}

export type WorkSectionController = ReturnType<typeof useWorkSectionController>;
