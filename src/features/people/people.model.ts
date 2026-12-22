import type { OrgBranch, OrgChart, OrgPerson, OrgPosition, PositionArea, PositionChoice } from './people.types';

export function areaOf(position: OrgPosition): PositionArea {
  return position.department ?? (position.level === 'member' ? 'member' : 'top');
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

export function holdersOf(chart: OrgChart, positionKey: string, branch: OrgBranch | null): OrgPerson[] {
  return chart.people.filter((p) => p.position_key === positionKey && (branch === null || p.branch === branch));
}

/** Why this choice cannot be saved, or null. The server applies the same rules. */
export function choiceProblem(chart: OrgChart, choice: PositionChoice, memberId: string): string | null {
  const position = chart.positions.find((p) => p.key === choice.positionKey);
  if (!position) return 'Choose a position.';
  if (needsBranch(position) && !choice.branch) return 'Choose male or female.';
  if (position.single_seat) {
    const holder = chart.people.find(
      (p) => p.id !== memberId && p.position_key === position.key && p.branch === (needsBranch(position) ? choice.branch : null) && p.interim === choice.interim
    );
    if (holder) return `${holder.name} holds this position. Take them off it first.`;
  }
  return null;
}
