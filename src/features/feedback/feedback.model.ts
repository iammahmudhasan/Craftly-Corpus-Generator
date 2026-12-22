import { FORMS } from './feedback.constants';
import type { Draft, OpenedReport, ReportKind, ReportRow } from './feedback.types';

export type Stage = 'new' | 'working' | 'done' | 'declined';

export function stageOf(row: Pick<ReportRow, 'status'>): Stage {
  if (row.status === 'resolved') return 'done';
  if (row.status === 'closed') return 'declined';
  return row.status === 'open' || row.status === 'in_review' ? 'new' : 'working';
}

export function stageLabel(row: Pick<ReportRow, 'status' | 'kind'>): string {
  const bug = row.kind === 'bug_report';
  return { new: 'New', working: bug ? 'Being fixed' : 'Being built', done: bug ? 'Fixed' : 'Added', declined: bug ? 'Closed' : 'Not now' }[stageOf(row)];
}

export const isFinished = (row: Pick<ReportRow, 'status'>) => row.status === 'resolved' || row.status === 'closed';

const WEIGHT = { critical: 0, high: 1, medium: 2, low: 3 };

/** What waits comes first: urgent before small, then the oldest. Finished ones follow, newest first. */
export function inboxOrder(rows: ReportRow[]): ReportRow[] {
  return [...rows].sort((a, b) => {
    const done = Number(isFinished(a)) - Number(isFinished(b));
    if (done !== 0) return done;
    if (isFinished(a)) return (b.reviewed_at ?? b.created_at).localeCompare(a.reviewed_at ?? a.created_at);
    return WEIGHT[a.priority] - WEIGHT[b.priority] || a.created_at.localeCompare(b.created_at);
  });
}

export const emptyDraft = (kind: ReportKind): Draft => ({ kind, title: '', area: '', priority: 'medium', answers: {} });

/** The first thing still missing, or null when the report can be sent. */
export function draftProblem(draft: Draft): string | null {
  if (draft.title.trim().length < 3) return 'Write a short title.';
  if (!draft.area) return 'Choose where it belongs.';
  const open = FORMS[draft.kind].questions.find((q) => q.required && !draft.answers[q.key]?.trim());
  return open ? `Answer: ${open.label}` : null;
}

export function priorityLabel(row: Pick<ReportRow, 'kind' | 'priority'>): string {
  const wanted = row.priority === 'critical' ? 'high' : row.priority;
  return FORMS[row.kind].priorities.find((p) => p.id === wanted)?.label ?? '';
}

/** Everything about a report as one Markdown text, to hand to a developer or a coding agent. */
export function taskText(row: ReportRow, opened: OpenedReport): string {
  const bug = row.kind === 'bug_report';
  const parts = [
    `# ${bug ? 'Bug' : 'Feature request'}: ${row.title}`,
    [`Report: ${row.id}`, `Where: ${row.area || 'not given'}`, `${FORMS[row.kind].priorityLabel} ${priorityLabel(row)}`, `Sent: ${row.created_at.slice(0, 16).replace('T', ' ')} UTC`].join('\n'),
    ...[...(opened.report?.sections ?? []), ...(opened.report?.context ?? [])].map((s) => `## ${s.label}\n${s.text}`),
  ];
  if (opened.shots.length > 0) parts.push(`## Screenshots (links work for one hour)\n${opened.shots.join('\n')}`);
  return parts.join('\n\n');
}
