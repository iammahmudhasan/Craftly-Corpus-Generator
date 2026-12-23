import type { WorkspaceSection } from '../../lib/workspaceNav';
import { CANONICAL_DEPARTMENTS } from './departments.constants';
import { isDayOff } from './workspace.model';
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

/** An answer and the day it was given on, by the clock of the device. */
export interface KeptToday {
  day: string;
  today: WorkspaceToday;
}

/**
 * What can be shown of a kept answer. On the same day all of it; on a later day nobody has come yet that
 * we know of, so who is here, the units and the chart wait for the new answer.
 */
export function todayFrom(kept: KeptToday | null, todayKey: string): WorkspaceToday | null {
  if (!kept?.today) return null;
  if (kept.day === todayKey) return kept.today;
  const { present: _present, units: _units, uploads: _uploads, ...rest } = kept.today;
  return rest;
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

export interface Presence {
  /** Every day marked so far. */
  total: number;
  /** Share of the last seven days, and the same for each of the last 14 days, oldest first. */
  percent: number;
  days: { day: string; percent: number }[];
}

/**
 * How regularly somebody came. Each point is the share of the seven days up to it, counted from their
 * first marked day. Friday is the day off: it counts only for somebody who came. Today counts once it is
 * marked, so nobody drops in the morning.
 */
export function presence(markedDays: string[], todayKey: string): Presence {
  const marked = new Set(markedDays.map((d) => d.slice(0, 10)));
  const first = [...marked].sort()[0];
  const end = marked.has(todayKey) ? todayKey : lastDays(todayKey, 2)[0];
  const days = lastDays(end, 14).map((day) => {
    const week = lastDays(day, 7).filter((d) => first !== undefined && d >= first && (!isDayOff(d) || marked.has(d)));
    return { day, percent: week.length ? Math.round((week.filter((d) => marked.has(d)).length / week.length) * 100) : 0 };
  });
  return { total: marked.size, percent: days[days.length - 1].percent, days };
}

/** A smooth line through percentages (0 to 100) in a box; it never leaves the box. */
export function smoothLine(values: number[], width: number, height: number): string {
  const at = values.map((v, i) => [(i / Math.max(1, values.length - 1)) * width, height - (v / 100) * height]);
  const y = (n: number) => Math.max(0, Math.min(height, n)).toFixed(1);
  return at.reduce((line, p, i) => {
    if (i === 0) return `M${p[0].toFixed(1)} ${y(p[1])}`;
    const [a, b, d] = [at[Math.max(0, i - 2)], at[i - 1], at[Math.min(at.length - 1, i + 1)]];
    return `${line}C${(b[0] + (p[0] - a[0]) / 6).toFixed(1)} ${y(b[1] + (p[1] - a[1]) / 6)} ${(p[0] - (d[0] - b[0]) / 6).toFixed(1)} ${y(p[1] - (d[1] - b[1]) / 6)} ${p[0].toFixed(1)} ${y(p[1])}`;
  }, '');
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
