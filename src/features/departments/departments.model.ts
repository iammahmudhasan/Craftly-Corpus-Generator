import type { DepartmentId } from '../../types/database';
import { unitLabel } from '../../lib/workspaceDepartments';
import { DEPARTMENT_IDS, HANDBOOK_MAX_BYTES, ITEM_STATES, TEAM_ABOUT, TEAM_NAME, UNIT_ABOUT } from './departments.constants';
import type { Decider, DepartmentItem, DepartmentOverview, JoinRequest, TeamKey, UnitKey, UnitMember } from './departments.types';

export { unitLabel };

export const isDepartment = (key: string): key is DepartmentId => (DEPARTMENT_IDS as readonly string[]).includes(key);

/** What somebody sees first: a CEO all departments, a member their own, and anyone without one the choice. */
export function firstView(overview: DepartmentOverview): 'all' | 'join' | UnitKey {
  if (overview.can_manage) return 'all';
  return overview.my_unit ?? 'join';
}

export interface JoinOption {
  department: DepartmentId;
  team: TeamKey | null;
  label: string;
  about: string;
}

/** What somebody can ask for: every department but their own, and the Security Team under Operations. */
export function joinOptions(overview: Pick<DepartmentOverview, 'my_unit' | 'my_team' | 'led_unit'>, asIntern: boolean): JoinOption[] {
  const own = asIntern ? overview.led_unit : overview.my_unit;
  return DEPARTMENT_IDS.flatMap((department): JoinOption[] => {
    const whole = department === own ? [] : [{ department, team: null, label: unitLabel(department), about: UNIT_ABOUT[department] }];
    const team = department === 'operations' && overview.my_team !== 'security' && !(asIntern && own === department);
    return team ? [...whole, { department, team: 'security', label: TEAM_NAME, about: TEAM_ABOUT }] : whole;
  });
}

/** Whom a request is with, for a heading: the chief and the head, or the CEO while there is neither. */
export function withWhom(deciders: Decider[]): string {
  return deciders.length === 0 ? 'the CEO' : deciders.map((d) => d.name).join(' and ');
}

/** Where somebody wants to go. */
export function requestLine(r: Pick<JoinRequest, 'to_department' | 'from_department' | 'team' | 'as_intern' | 'title'>): string {
  const to = r.team ? `${unitLabel(r.to_department)}, ${TEAM_NAME}` : unitLabel(r.to_department);
  if (r.as_intern) return `Internship in ${to}, next to ${r.title ?? 'the own position'}`;
  return r.from_department && r.from_department !== r.to_department ? `${unitLabel(r.from_department)} to ${to}` : to;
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
