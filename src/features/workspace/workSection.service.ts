import type { DepartmentId } from '../../lib/workspaceDepartments';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { workAttachmentDownloadName, workAttachmentMime } from './workAttachment.model';
import {
  buildWorkAttachmentStoragePath,
  WORK_ATTACHMENTS_BUCKET,
  type WorkAttachmentMeta,
  type WorkAttendanceRecord,
  type WorkAttendanceStatus,
  type WorkLeaveRequestRecord,
  type WorkLeaveType,
  type WorkTaskRecord,
  type WorkTaskStatus,
} from '../../lib/workspaceWork';

export async function persistWorkAttendanceRecord(params: {
  localRecord: WorkAttendanceRecord;
  userId?: string | null;
  displayName: string;
  departmentId: DepartmentId;
  todayKey: string;
  nextStatus: WorkAttendanceStatus;
  trimmedNote: string;
  nowIso: string;
}): Promise<WorkAttendanceRecord> {
  const {
    localRecord,
    userId,
    displayName,
    departmentId,
    todayKey,
    nextStatus,
    trimmedNote,
    nowIso,
  } = params;

  if (!isSupabaseConfigured || !userId) {
    return localRecord;
  }

  const { data, error } = await supabase
    .from('work_attendance')
    .upsert(
      {
        user_id: userId,
        user_name: displayName,
        department_id: departmentId,
        attendance_date: todayKey,
        status: nextStatus,
        note: trimmedNote,
        marked_at: nowIso,
      },
      { onConflict: 'user_id,attendance_date' }
    )
    .select('id, user_id, user_name, department_id, attendance_date, status, note, marked_at')
    .single();

  if (error) {
    throw new Error(error.message || 'Failed to mark attendance.');
  }
  return data ? (data as WorkAttendanceRecord) : localRecord;
}

export async function uploadWorkTaskAttachments(params: {
  userId?: string | null;
  taskId: string;
  files: File[];
  onProgress?: (done: number) => void;
}): Promise<WorkAttachmentMeta[]> {
  const { userId, taskId, files, onProgress } = params;
  const uploadedAttachments: WorkAttachmentMeta[] = [];
  // Two files can sanitize to the same name; give later ones a numeric prefix so an
  // upsert never overwrites an attachment uploaded earlier in this task.
  const usedPaths = new Set<string>();

  for (const file of files) {
    let storagePath: string | null = null;
    if (isSupabaseConfigured && userId) {
      let targetPath = buildWorkAttachmentStoragePath(userId, taskId, file.name);
      for (let n = 2; usedPaths.has(targetPath); n++) {
        targetPath = buildWorkAttachmentStoragePath(userId, taskId, `${n}_${file.name}`);
      }
      usedPaths.add(targetPath);
      const { error: uploadErr } = await supabase.storage
        .from(WORK_ATTACHMENTS_BUCKET)
        // The client sends the type of the file itself and ignores `contentType` for one.
        .upload(targetPath, file.slice(0, file.size, workAttachmentMime(file.name)), { upsert: true });
      if (uploadErr) {
        throw new Error(`Failed to upload "${file.name}": ${uploadErr.message}`);
      }
      storagePath = targetPath;
    }

    uploadedAttachments.push({
      name: file.name,
      size_bytes: file.size,
      mime_type: workAttachmentMime(file.name),
      storage_path: storagePath,
    });
    onProgress?.(uploadedAttachments.length);
  }

  return uploadedAttachments;
}

export async function persistWorkTaskRecord(params: {
  localTask: WorkTaskRecord;
  userId?: string | null;
  taskId: string;
  displayName: string;
  departmentId: DepartmentId;
  trimmedNotes: string;
  uploadedAttachments: WorkAttachmentMeta[];
  asIntern: boolean;
}): Promise<WorkTaskRecord> {
  const {
    localTask,
    userId,
    taskId,
    displayName,
    departmentId,
    trimmedNotes,
    uploadedAttachments,
    asIntern,
  } = params;

  if (!isSupabaseConfigured || !userId) {
    return localTask;
  }

  const { data, error } = await supabase
    .from('work_tasks')
    .insert({
      id: taskId,
      submitted_by: userId,
      submitter_name: displayName,
      department_id: departmentId,
      notes: trimmedNotes,
      attachments: uploadedAttachments,
      as_intern: asIntern,
      status: 'submitted',
    })
    .select(
      'id, submitted_by, submitter_name, department_id, notes, as_intern, attachments, status, reviewed_by, reviewed_at, review_note, created_at, updated_at'
    )
    .single();

  if (error) {
    throw new Error(error.message || 'Failed to submit task.');
  }
  return data ? (data as WorkTaskRecord) : localTask;
}

export async function persistWorkLeaveRequest(params: {
  localLeave: WorkLeaveRequestRecord;
  userId?: string | null;
  displayName: string;
  departmentId: DepartmentId;
  leaveType: WorkLeaveType;
  leaveStartDate: string;
  leaveEndDate: string;
  trimmedReason: string;
}): Promise<WorkLeaveRequestRecord> {
  const {
    localLeave,
    userId,
    displayName,
    departmentId,
    leaveType,
    leaveStartDate,
    leaveEndDate,
    trimmedReason,
  } = params;

  if (!isSupabaseConfigured || !userId) {
    return localLeave;
  }

  const { data, error } = await supabase
    .from('work_leave_requests')
    .insert({
      requester_id: userId,
      requester_name: displayName,
      department_id: departmentId,
      leave_type: leaveType,
      start_date: leaveStartDate,
      end_date: leaveEndDate,
      reason: trimmedReason,
      status: 'pending',
    })
    .select(
      'id, requester_id, requester_name, department_id, leave_type, start_date, end_date, reason, status, reviewed_by, reviewed_at, created_at, updated_at'
    )
    .single();

  if (error) {
    throw new Error(error.message || 'Failed to submit leave request.');
  }
  return data ? (data as WorkLeaveRequestRecord) : localLeave;
}

export async function persistWorkLeaveStatusUpdate(params: {
  leaveId: string;
  nextStatus: 'approved' | 'declined' | 'cancelled';
  userId?: string | null;
  nowIso: string;
}): Promise<void> {
  const { leaveId, nextStatus, userId, nowIso } = params;
  if (!isSupabaseConfigured || !userId) return;

  const payload =
    nextStatus === 'cancelled'
      ? { status: 'cancelled' }
      : { status: nextStatus, reviewed_by: userId, reviewed_at: nowIso };
  const { data, error } = await supabase.from('work_leave_requests').update(payload).eq('id', leaveId).select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('This request was already decided, or it is not yours to decide.');
}

export async function persistWorkTaskStatusUpdate(params: {
  taskId: string;
  nextStatus: WorkTaskStatus;
  reviewNote: string;
  userId?: string | null;
  nowIso: string;
}): Promise<void> {
  const { taskId, nextStatus, reviewNote, userId, nowIso } = params;
  if (!isSupabaseConfigured || !userId) return;

  const { data, error } = await supabase
    .from('work_tasks')
    .update({ status: nextStatus, review_note: reviewNote, reviewed_by: userId, reviewed_at: nowIso })
    .eq('id', taskId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('This work is not yours to review.');
}

/** A link that downloads the file under its own name, so the page stays where it is. */
export async function createWorkAttachmentSignedUrl(storagePath: string, name: string): Promise<string | null> {
  if (!storagePath || !isSupabaseConfigured) return null;
  const { data, error } = await supabase.storage
    .from(WORK_ATTACHMENTS_BUCKET)
    .createSignedUrl(storagePath, 120, { download: workAttachmentDownloadName(storagePath, name) });
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}
