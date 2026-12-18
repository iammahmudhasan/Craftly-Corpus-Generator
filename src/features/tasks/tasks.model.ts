import { MAX_TASK_PACKAGE_BYTES, TASK_CHECK_HINTS, TASK_UPLOAD_ERRORS } from './tasks.constants';
import type { CodingTaskCheck, MyCodingTask } from './tasks.types';

export interface TaskFixHint {
  id: string;
  name: string;
  detail: string;
  hint: string;
}

/** Failing checks of a task, each with a plain-language fix. */
export function taskFixHints(task: Pick<MyCodingTask, 'checks' | 'rejection_reason' | 'duplicate_of'>): TaskFixHint[] {
  const failing = (task.checks ?? []).filter((c: CodingTaskCheck) => c.status === 'fail');
  const hints = failing.map((c) => ({
    id: c.id,
    name: c.name,
    detail: c.detail ?? '',
    hint: TASK_CHECK_HINTS[c.id] ?? 'Read the check detail, fix the package and upload it again with the same task_id.',
  }));
  if (task.duplicate_of && !hints.some((h) => h.id === 'V11')) {
    hints.push({ id: 'V11', name: 'exact duplicate', detail: '', hint: TASK_CHECK_HINTS.V11 });
  }
  if (hints.length === 0 && task.rejection_reason) {
    hints.push({ id: '?', name: 'rejected', detail: task.rejection_reason, hint: 'Fix the reason shown and upload again with the same task_id.' });
  }
  return hints;
}

/** Client-side guard before sending a package; the server checks everything again. */
export function validateTaskFile(file: { name: string; size: number }): string | null {
  if (!file.name.toLowerCase().endsWith('.zip')) return 'Choose a .zip task package.';
  if (file.size === 0) return 'The file is empty.';
  if (file.size > MAX_TASK_PACKAGE_BYTES) return TASK_UPLOAD_ERRORS.package_too_large;
  return null;
}

export function uploadErrorMessage(code: string, serverError?: string): string {
  return TASK_UPLOAD_ERRORS[code] ?? serverError ?? `Upload failed (${code}).`;
}

export function uploadSuccessMessage(code: string, taskId: string | null): string {
  const id = taskId ?? 'task';
  if (code === 'exists') return `${id} is already uploaded with the same contents.`;
  if (code === 'replaced') return `${id} was replaced and will be checked again.`;
  return `${id} uploaded. It is checked within about 10 minutes.`;
}
