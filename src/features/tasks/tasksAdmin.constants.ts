import type { AdminTaskFilter, CodingTaskReviewStatus, CodingTaskVerdict, TaskFileSection } from './tasksAdmin.types';

/** Reviewer checklist; keys must match CHECKLIST_KEYS in corpus-upload/coding_task_review_routes.ts. */
export const REVIEW_CHECKLIST: readonly { key: string; label: string; hint: string }[] = [
  { key: 'statement_clear', label: 'Statement is clear', hint: 'Reads like a real issue: symptom, how to reproduce, what was expected.' },
  { key: 'no_answer_leak', label: 'No answer leak', hint: 'The statement and visible tests do not name the faulty line or give away the fix.' },
  { key: 'not_trivial', label: 'Not trivial', hint: 'Solving it needs reading and reasoning, not a one-character guess.' },
  { key: 'hidden_tests_fair', label: 'Hidden tests are fair', hint: 'They check behaviour the statement asks for, nothing unstated.' },
  { key: 'fix_minimal', label: 'Fix is focused', hint: 'The reference fix changes what the bug needs and nothing unrelated.' },
  { key: 'realistic_code', label: 'Realistic code', hint: 'The repo looks like real code, not a puzzle built around the bug.' },
];

export const VERDICTS: readonly { id: CodingTaskVerdict; label: string; tone: string }[] = [
  { id: 'approved', label: 'Approve', tone: 'bg-emerald-600 hover:bg-emerald-700 text-white' },
  { id: 'needs_fix', label: 'Needs fix', tone: 'bg-amber-500 hover:bg-amber-600 text-white' },
  { id: 'rejected', label: 'Reject', tone: 'bg-rose-600 hover:bg-rose-700 text-white' },
];

export const REVIEW_STATUS_LABELS: Record<CodingTaskReviewStatus, string> = {
  unreviewed: 'Not reviewed',
  approved: 'Approved',
  needs_fix: 'Needs fix',
  rejected: 'Rejected in review',
};

export const REVIEW_STATUS_TONE: Record<CodingTaskReviewStatus, string> = {
  unreviewed: 'bg-zinc-100 text-zinc-600',
  approved: 'bg-emerald-50 text-emerald-700',
  needs_fix: 'bg-amber-50 text-amber-700',
  rejected: 'bg-rose-50 text-rose-700',
};

export const ADMIN_TASK_FILTERS: readonly { id: AdminTaskFilter; label: string; status?: string; review?: string }[] = [
  { id: 'queue', label: 'Review queue', review: 'queue' },
  { id: 'all', label: 'All' },
  { id: 'approved', label: 'Approved', review: 'approved' },
  { id: 'needs_fix', label: 'Needs fix', review: 'needs_fix' },
  { id: 'review_rejected', label: 'Rejected in review', review: 'rejected' },
  { id: 'validator_rejected', label: 'Failed checks', status: 'rejected' },
  { id: 'pending', label: 'Checking', status: 'pending' },
];

export const FILE_SECTIONS: readonly { id: TaskFileSection; label: string }[] = [
  { id: 'repo', label: 'Code' },
  { id: 'visible', label: 'Visible tests' },
  { id: 'hidden', label: 'Hidden tests' },
  { id: 'solution', label: 'Fix' },
  { id: 'other', label: 'Transcript' },
];

export const REVIEW_ERRORS: Record<string, string> = {
  note_required: 'Write a note of at least 10 characters for Needs fix or Reject; the contributor sees it.',
  own_task: 'You cannot review your own task.',
  not_validated: 'Only tasks that passed the automatic checks can be reviewed.',
  not_found: 'This task no longer exists.',
};
