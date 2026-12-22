import type { WorkspaceSection } from '../../lib/workspaceNav';
import { CANONICAL_DEPARTMENTS } from './departments.constants';
import type { WorkNavTabId, WorkTaskRecord } from './workspace.types';

/** From workspace_today: everybody for the CEO, the own people for a chief, null for a member. */
export interface WorkspaceToday {
  scope: 'all' | 'unit' | null;
  people?: number;
  present?: number;
  units?: { key: string; members: number; present: number }[];
  uploads?: { day: string; count: number }[];
  unplaced?: number;
  join_requests?: number;
  feedback?: number;
  feedback_title?: string | null;
}

export interface WaitingItem {
  id: 'signups' | 'unplaced' | 'join' | 'tasks' | 'leaves' | 'feedback';
  title: string;
  note: string;
  count: number;
  section: WorkspaceSection;
  tab?: WorkNavTabId;
}

/** What only this person can move on. People who cannot start yet come first. */
export function waitingItems(today: WorkspaceToday, signups: number, tasks: number, leaves: number): WaitingItem[] {
  const feedback = today.feedback ?? 0;
  const items: WaitingItem[] = [
    { id: 'signups', title: 'People asking to join', note: 'Approve them in People', count: signups, section: 'people' },
    { id: 'join', title: 'Department requests', note: 'Members chose where to work', count: today.join_requests ?? 0, section: 'department' },
    { id: 'tasks', title: 'Work to review', note: 'Sent in by your people', count: tasks, section: 'work', tab: 'review' },
    { id: 'leaves', title: 'Leave requests', note: 'Approve or decline', count: leaves, section: 'work', tab: 'review' },
    { id: 'unplaced', title: 'People without a position', note: 'Place them in People', count: today.unplaced ?? 0, section: 'people' },
    { id: 'feedback', title: feedback === 1 ? 'New feedback' : 'Bug reports and ideas', note: today.feedback_title ?? '', count: feedback, section: 'feedback' },
  ];
  return items.filter((i) => i.count > 0);
}

type UnitToday = NonNullable<WorkspaceToday['units']>[number];

/** Every department, also one nobody works in yet; the server sends only units with people. */
export function allUnits(units: UnitToday[]): UnitToday[] {
  const empty = CANONICAL_DEPARTMENTS.filter((d) => !units.some((u) => u.key === d.id));
  return [...units, ...empty.map((d) => ({ key: d.id, members: 0, present: 0 }))];
}

/** The name to greet with: the first one that is not a title or one of the very common first parts. */
export function firstName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  return parts.find((p) => p.length > 1 && !/^(md|mohd|mst|mohammad|mohammed|muhammad|dr|mr|mrs|ms|engr|prof)\.?$/i.test(p)) ?? fullName.trim();
}

/** One dot per person; from 160 people on, the dots show the share. */
export function peopleDots(present: number, people: number): { total: number; filled: number } {
  const total = Math.min(people, 160);
  if (total === people) return { total, filled: Math.min(present, total) };
  const share = Math.round((present / people) * total);
  return { total, filled: present > 0 ? Math.max(1, Math.min(share, total)) : 0 };
}

/** The last `count` days up to and including today, oldest first. */
export function lastDays(todayKey: string, count: number): string[] {
  const end = Date.parse(`${todayKey}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(end - (count - 1 - i) * 86_400_000).toISOString().slice(0, 10));
}

const TASK_NOTES: Record<WorkTaskRecord['status'], string> = {
  submitted: 'Waiting for review',
  in_review: 'Being reviewed',
  needs_revision: 'Changes asked, open it to see what',
  accepted: 'Accepted',
};

/** The own work worth a look: what has to be changed first, then the newest. */
export function recentWork(tasks: WorkTaskRecord[]): { id: string; title: string; note: string; status: WorkTaskRecord['status'] }[] {
  return [...tasks]
    .sort((a, b) => Number(b.status === 'needs_revision') - Number(a.status === 'needs_revision') || b.created_at.localeCompare(a.created_at))
    .slice(0, 3)
    .map((t) => ({ id: t.id, title: t.notes.trim().split('\n')[0] || t.attachments[0]?.name || 'Submitted work', note: TASK_NOTES[t.status], status: t.status }));
}
