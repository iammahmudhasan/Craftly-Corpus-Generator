import { REVIEW_CHECKLIST, REVIEW_ERRORS } from './tasksAdmin.constants';
import type { CodingTaskVerdict, ReviewChecklist, TaskFileSection, TaskPackageFile } from './tasksAdmin.types';

/** Verdict the checklist points to: all yes → approve, any no → needs fix, unanswered → none. */
export function suggestedVerdict(checklist: ReviewChecklist): CodingTaskVerdict | null {
  const answers = REVIEW_CHECKLIST.map((c) => checklist[c.key]);
  if (answers.some((a) => a === false)) return 'needs_fix';
  if (answers.every((a) => a === true)) return 'approved';
  return null;
}

/** Client-side mirror of the SQL rule, so the reviewer sees the problem before saving. */
export function reviewProblem(verdict: CodingTaskVerdict | null, note: string): string | null {
  if (!verdict) return 'Choose a verdict.';
  if (verdict !== 'approved' && note.trim().length < 10) return REVIEW_ERRORS.note_required;
  if (note.length > 2000) return 'The note is longer than 2000 characters.';
  return null;
}

/** Default note lines for every "no" answer, so the contributor learns what to fix. */
export function draftNote(checklist: ReviewChecklist): string {
  return REVIEW_CHECKLIST.filter((c) => checklist[c.key] === false)
    .map((c) => `- ${c.label}: ${c.hint}`)
    .join('\n');
}

export function filesBySection(files: TaskPackageFile[]): Record<TaskFileSection, TaskPackageFile[]> {
  const out: Record<TaskFileSection, TaskPackageFile[]> = { repo: [], visible: [], hidden: [], solution: [], other: [] };
  for (const f of files) out[f.section].push(f);
  return out;
}

export function reviewErrorMessage(code: string): string {
  return REVIEW_ERRORS[code] ?? `Could not save the review (${code}).`;
}

export function compactChecklist(checklist: ReviewChecklist): Record<string, boolean> {
  return Object.fromEntries(Object.entries(checklist).filter((e): e is [string, boolean] => typeof e[1] === 'boolean'));
}
