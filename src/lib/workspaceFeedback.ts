import type { DepartmentId } from '../types/database';

export type FeedbackKind = 'bug_report' | 'feature_request';
export type FeedbackPriority = 'low' | 'medium' | 'high' | 'critical';
export type FeedbackStatus =
  | 'open'
  | 'in_review'
  | 'planned'
  | 'in_progress'
  | 'resolved'
  | 'closed';

export interface WorkspaceFeedbackItem {
  id: string;
  kind: FeedbackKind;
  title: string;
  description: string;
  priority: FeedbackPriority;
  status: FeedbackStatus;
  admin_note: string | null;
  department_id: DepartmentId;
  submitted_by: string;
  submitter_name: string;
  submitter_role_title: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export const FEEDBACK_KIND_OPTIONS: readonly {
  id: FeedbackKind;
  label: string;
  listHeading: string;
  pluralTitle: string;
  emptyPrompt: string;
  createHeading: string;
  submitLabel: string;
}[] = [
  {
    id: 'bug_report',
    label: 'Bug Report',
    listHeading: 'BUG REPORT',
    pluralTitle: 'Bug Reports',
    emptyPrompt: 'Choose a bug report to review its status.',
    createHeading: 'New Bug Report',
    submitLabel: 'Submit Bug Report',
  },
  {
    id: 'feature_request',
    label: 'Feature Request',
    listHeading: 'FEATURE REQUEST',
    pluralTitle: 'Feature Requests',
    emptyPrompt: 'Choose a feature request to review its status.',
    createHeading: 'New Feature Request',
    submitLabel: 'Submit Feature Request',
  },
] as const;

export const FEEDBACK_PRIORITY_OPTIONS: readonly {
  id: FeedbackPriority;
  label: string;
}[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'critical', label: 'Critical' },
] as const;

export const FEEDBACK_STATUS_OPTIONS: readonly {
  id: FeedbackStatus;
  label: string;
}[] = [
  { id: 'open', label: 'Open' },
  { id: 'in_review', label: 'In Review' },
  { id: 'planned', label: 'Planned' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'closed', label: 'Closed' },
] as const;

export const CLI_DIAGNOSTICS_MARKER = '--- CLI Diagnostics ---';

/** Identify bug reports submitted from the Corpus CLI (tagged `[CLI]` or carrying CLI diagnostics). */
export function isCliBugReport(
  item: Pick<WorkspaceFeedbackItem, 'kind' | 'title' | 'description'> | null | undefined
): boolean {
  if (!item || item.kind !== 'bug_report') return false;
  return (
    item.title.trim().startsWith('[CLI]') ||
    item.description.includes(CLI_DIAGNOSTICS_MARKER)
  );
}

export function getFeedbackKindMeta(kind: FeedbackKind) {
  return FEEDBACK_KIND_OPTIONS.find((item) => item.id === kind) ?? FEEDBACK_KIND_OPTIONS[0];
}

export function formatFeedbackStatusLabel(status: string | null | undefined): string {
  const match = FEEDBACK_STATUS_OPTIONS.find((s) => s.id === status);
  return match ? match.label : 'Open';
}

export function getFeedbackStatusBadgeClass(status: string | null | undefined): string {
  switch (status) {
    case 'resolved':
    case 'in_progress':
      return 'bg-[#09090B] text-white border-black';
    case 'in_review':
    case 'planned':
      return 'bg-zinc-200 text-black border-zinc-300';
    case 'closed':
      return 'bg-zinc-100 text-zinc-500 border-zinc-200';
    case 'open':
    default:
      return 'bg-white text-black border-zinc-300';
  }
}

export function validateFeedbackDraft(input: {
  title: string;
  description: string;
}):
  | { ok: true; title: string; description: string }
  | { ok: false; error: string } {
  const cleanTitle = input.title.trim();
  const cleanDescription = input.description.trim();

  if (cleanTitle.length < 3) {
    return { ok: false, error: 'Title must be at least 3 characters long.' };
  }
  if (cleanTitle.length > 160) {
    return { ok: false, error: 'Title must be 160 characters or fewer.' };
  }
  if (cleanDescription.length > 4000) {
    return { ok: false, error: 'Description must be 4000 characters or fewer.' };
  }

  return {
    ok: true,
    title: cleanTitle,
    description: cleanDescription,
  };
}

export function sortFeedbackNewestFirst(
  items: WorkspaceFeedbackItem[]
): WorkspaceFeedbackItem[] {
  return [...items].sort((a, b) => {
    const tA = Date.parse(a.created_at) || 0;
    const tB = Date.parse(b.created_at) || 0;
    if (tB !== tA) return tB - tA;
    return b.id.localeCompare(a.id);
  });
}

export interface FeedbackRealtimeChange {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  newRow?: WorkspaceFeedbackItem | null;
  oldRow?: { id?: string | null } | null;
}

export function applyFeedbackRealtimeEvent(
  current: WorkspaceFeedbackItem[],
  change: FeedbackRealtimeChange
): WorkspaceFeedbackItem[] {
  if (change.eventType === 'DELETE') {
    const deletedId = change.oldRow?.id;
    if (!deletedId) return current;
    return current.filter((item) => item.id !== deletedId);
  }

  const nextRow = change.newRow;
  if (!nextRow || !nextRow.id) return current;

  const existingIdx = current.findIndex((item) => item.id === nextRow.id);
  if (existingIdx === -1) {
    return sortFeedbackNewestFirst([nextRow, ...current]);
  }

  const updated = [...current];
  updated[existingIdx] = nextRow;
  return sortFeedbackNewestFirst(updated);
}

export const FEEDBACK_CACHE_KEY = 'craftly_workspace_feedback_cache_v1';

export function readFeedbackCache(): WorkspaceFeedbackItem[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(FEEDBACK_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? sortFeedbackNewestFirst(parsed as WorkspaceFeedbackItem[]) : [];
  } catch {
    return [];
  }
}

export function writeFeedbackCache(items: WorkspaceFeedbackItem[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      FEEDBACK_CACHE_KEY,
      JSON.stringify(sortFeedbackNewestFirst(items).slice(0, 300))
    );
  } catch {
    // Ignore localStorage quota/privacy limits
  }
}
