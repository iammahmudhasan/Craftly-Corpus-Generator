import { CANONICAL_DEPARTMENTS } from '../../lib/workspaceDepartments';
import type { DepartmentId } from '../../types/database';
import { HANDBOOK_MAX_BYTES, ITEM_STATES } from './departments.constants';
import type { DepartmentItem, DepartmentOverview, UnitKey, UnitMember } from './departments.types';

export const INTELLIGENCE_LABEL = 'Specialized Intelligence Team';

export function unitLabel(key: UnitKey): string {
  return CANONICAL_DEPARTMENTS.find((d) => d.id === key)?.label ?? INTELLIGENCE_LABEL;
}

/** What somebody sees first: a CEO all departments, a member their own, and anyone without one the choice. */
export function firstView(overview: DepartmentOverview): 'all' | 'join' | UnitKey {
  if (overview.can_manage) return 'all';
  return overview.my_unit ?? 'join';
}

/** Open items first, then the newest. */
export function sortItems(items: DepartmentItem[]): DepartmentItem[] {
  const done = (i: DepartmentItem) => Number(i.status === ITEM_STATES[i.resource_type].done);
  return [...items].sort((a, b) => done(a) - done(b) || b.created_at.localeCompare(a.created_at));
}

export function memberNote(m: Pick<UnitMember, 'title' | 'branch' | 'level'>): string {
  return m.level === 'chief' && m.branch ? `${m.title} · ${m.branch}` : m.title;
}

export const TODAY_LABELS = { present: 'Present', remote: 'Remote', half_day: 'Half day' } as const;

export function handbookProblem(file: { name: string; size: number }): string | null {
  if (!/\.pdf$/i.test(file.name)) return 'The handbook must be a PDF.';
  if (file.size <= 0) return 'This file is empty.';
  if (file.size > HANDBOOK_MAX_BYTES) return 'The handbook can be up to 20 MB.';
  return null;
}

/** One PDF per department, under its own folder: the storage rules read the first folder. */
export function handbookPath(department: DepartmentId): string {
  return `${department}/handbook.pdf`;
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
