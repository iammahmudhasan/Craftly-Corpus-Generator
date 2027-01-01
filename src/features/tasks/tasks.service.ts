import { supabase, supabaseUrl } from '../../lib/supabase';
import { uploadErrorMessage, uploadSuccessMessage } from './tasks.model';
import type { MyCodingTasksResponse, TaskUploadResult } from './tasks.types';
import { askServer } from '../../lib/askServer';

export const uploadUrl = () => `${supabaseUrl}/functions/v1/corpus-upload`;

export async function accessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (error || !token || !supabaseUrl) throw new Error('Your session has expired. Please sign in again.');
  return token;
}

/** The signed-in contributor's own coding tasks with their validator checks. */
export async function fetchMyCodingTasks(): Promise<MyCodingTasksResponse> {
  const res = await askServer(`${uploadUrl()}?action=task_mine`, {
    headers: { Authorization: `Bearer ${await accessToken()}` },
  });
  const payload = (await res.json().catch(() => ({}))) as Partial<MyCodingTasksResponse> & { error?: string };
  if (!res.ok) throw new Error(payload.error || `Could not load your coding tasks (HTTP ${res.status}).`);
  return { by_status: payload.by_status ?? {}, tasks: payload.tasks ?? [] };
}

/** Upload one craftly-task/1 ZIP with the website session. */
export async function uploadCodingTask(file: File): Promise<TaskUploadResult> {
  const res = await askServer(`${uploadUrl()}?action=task_upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/zip' },
    body: file,
  });
  const payload = (await res.json().catch(() => ({}))) as { code?: string; task_id?: string; error?: string };
  const code = payload.code ?? (res.ok ? 'created' : 'upload_failed');
  const taskId = payload.task_id ?? null;
  return {
    ok: res.ok,
    httpStatus: res.status,
    code,
    taskId,
    message: res.ok ? uploadSuccessMessage(code, taskId) : uploadErrorMessage(code, payload.error),
  };
}
