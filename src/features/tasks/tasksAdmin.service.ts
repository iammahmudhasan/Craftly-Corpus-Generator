import { accessToken, uploadUrl } from './tasks.service';
import { compactChecklist, reviewErrorMessage } from './tasksAdmin.model';
import type { AdminTaskList, CodingTaskVerdict, ReviewChecklist, TaskPackageView } from './tasksAdmin.types';
import { askServer } from '../../lib/askServer';

async function getJson<T>(params: Record<string, string>): Promise<T> {
  const res = await askServer(`${uploadUrl()}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${await accessToken()}` },
  });
  const payload = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) throw new Error(payload.error || payload.code || `Request failed (HTTP ${res.status}).`);
  return payload;
}

export function fetchAdminTaskList(filter: { status?: string; review?: string; q?: string }): Promise<AdminTaskList> {
  const params: Record<string, string> = { action: 'task_admin_list', limit: '200' };
  if (filter.status) params.status = filter.status;
  if (filter.review) params.review = filter.review;
  if (filter.q?.trim()) params.q = filter.q.trim();
  return getJson<AdminTaskList>(params);
}

export function fetchTaskPackage(taskId: string): Promise<TaskPackageView> {
  return getJson<TaskPackageView>({ action: 'task_package', task_id: taskId });
}

export async function submitTaskReview(input: {
  taskId: string;
  verdict: CodingTaskVerdict;
  checklist: ReviewChecklist;
  note: string;
}): Promise<void> {
  const res = await askServer(`${uploadUrl()}?action=task_review`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      task_id: input.taskId,
      verdict: input.verdict,
      checklist: compactChecklist(input.checklist),
      note: input.note.trim() || null,
    }),
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
    throw new Error(payload.code ? reviewErrorMessage(payload.code) : payload.error || `HTTP ${res.status}`);
  }
}
