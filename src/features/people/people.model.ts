import { BRANCHES } from './people.constants';
import type { MemberRow, OrgBranch, OrgChart, OrgPerson, OrgPosition, PositionArea, PositionChoice } from './people.types';

export function areaOf(position: OrgPosition): PositionArea {
  if (position.unit && !position.department) return position.unit;
  return position.department ?? (position.level === 'member' ? 'member' : 'top');
}

/** Units outside every department, under the name the database gives them; it only sends them to people who may know of them (docs/decisions/0048). */
export function specialAreas(positions: readonly OrgPosition[]): { area: PositionArea; name: string }[] {
  const found = new Map<string, string>();
  for (const p of positions) if (p.unit && !p.department && !found.has(p.unit)) found.set(p.unit, p.team ?? p.unit);
  return [...found].map(([area, name]) => ({ area, name }));
}

/** Positions of one area, grouped by team in their own order. */
export function groupPositions(positions: readonly OrgPosition[], area: PositionArea): { team: string | null; positions: OrgPosition[] }[] {
  const groups: { team: string | null; positions: OrgPosition[] }[] = [];
  for (const p of positions) {
    if (areaOf(p) !== area) continue;
    const group = groups.find((g) => g.team === p.team);
    if (group) group.positions.push(p);
    else groups.push({ team: p.team, positions: [p] });
  }
  return groups;
}

/** The board has no male and female sides; everyone below it does. */
export function needsBranch(position: OrgPosition | null | undefined): boolean {
  return Boolean(position) && !['chairman', 'vice_chairman', 'director'].includes(position!.level);
}

/** Working positions of a department; nobody is an intern as chief, head or team lead. */
export function canIntern(position: OrgPosition | null | undefined): boolean {
  return position?.level === 'staff' && !position.single_seat;
}

/** Whether an internship can stand next to what this member holds. The server applies the same rule. */
export function mayInternBeside(member: Pick<MemberRow, 'intern'>, position: OrgPosition | null | undefined): boolean {
  return !member.intern && Boolean(position) && ['chief', 'head', 'staff'].includes(position!.level);
}

/** What somebody can be an intern in next to `own`; a chief not in the department they lead. */
export function sidePositions(chart: OrgChart, own: OrgPosition): OrgPosition[] {
  return chart.positions.filter((p) => canIntern(p) && p.key !== own.key && !(own.level === 'chief' && p.department === own.department));
}

/** The board and CEO rows of the structure page. The interim CEO has rows of their own; the female one shows once it is held. */
export function topRows(chart: OrgChart): { key: string; title: string; people: OrgPerson[] }[] {
  return groupPositions(chart.positions, 'top').flatMap((g) => g.positions).flatMap((p) => {
    if (p.level !== 'ceo') return [{ key: p.key, title: p.title, people: holdersOf(chart, p.key, null) }];
    const seats = [false, true].flatMap((interim) =>
      BRANCHES.map((b) => ({
        key: `${p.key}-${interim ? 'interim-' : ''}${b.id}`,
        title: `${interim ? 'Interim CEO' : p.title}, ${b.label.toLowerCase()}`,
        people: holdersOf(chart, p.key, b.id).filter((h) => h.interim === interim),
      }))
    );
    return seats.filter((s) => !s.key.endsWith('interim-female') || s.people.length > 0);
  });
}

export function moreHolders(chart: OrgChart, positionKey: string, branch: OrgBranch | null): number {
  return chart.more?.find((m) => m.position_key === positionKey && m.branch === branch)?.count ?? 0;
}

export function holdersOf(chart: OrgChart, positionKey: string, branch: OrgBranch | null): OrgPerson[] {
  return chart.people.filter((p) => p.position_key === positionKey && (branch === null || p.branch === branch));
}

/** Why this choice cannot be saved, or null. The server applies the same rules. */
export function choiceProblem(chart: OrgChart, choice: PositionChoice, memberId: string): string | null {
  const position = chart.positions.find((p) => p.key === choice.positionKey);
  if (!position) return 'Choose a position.';
  if (needsBranch(position) && !choice.branch) return 'Choose male or female.';
  if (canIntern(position) && choice.intern === null) return 'Choose intern or permanent.';
  if (position.single_seat) {
    const holder = chart.people.find(
      (p) => p.id !== memberId && p.position_key === position.key && p.branch === (needsBranch(position) ? choice.branch : null) && p.interim === choice.interim
    );
    if (holder) return `${holder.name} holds this position. Take them off it first.`;
  }
  return null;
}
