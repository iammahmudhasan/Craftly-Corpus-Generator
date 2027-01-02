import type { UserProfile } from '../../types/database';
import { hasNoPosition } from '../../lib/workspaceNav';
import { CANONICAL_DEPARTMENTS } from './departments.constants';
import type { DepartmentAccessPolicy, DepartmentDefinition, DepartmentId } from './departments.types';

/** Normalize raw department strings or short aliases to canonical DepartmentId values. */
export function normalizeDepartmentId(raw: unknown): DepartmentId {
  const normalized = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

  if (normalized === 'marketing') return 'marketing';
  if (normalized === 'human_resources' || normalized === 'hr') return 'human_resources';
  if (normalized === 'finance') return 'finance';
  if (normalized === 'public_relations' || normalized === 'pr') return 'public_relations';
  if (normalized === 'engineering_research' || normalized === 'engineering_&_research') return 'engineering_research';
  return 'operations';
}

/** Return metadata definition for a canonical department, falling back to Operations. */
export function getDepartmentDefinition(departmentId: DepartmentId): DepartmentDefinition {
  return (
    CANONICAL_DEPARTMENTS.find((dept) => dept.id === departmentId) ?? CANONICAL_DEPARTMENTS[0]
  );
}

/** Detect executive CEO position titles. */
export function isCeoPosition(positionTitle: unknown): boolean {
  const normalized = String(positionTitle || '')
    .trim()
    .toLowerCase();
  return (
    normalized === 'ceo' ||
    normalized === 'chief executive officer' ||
    normalized === 'interim ceo'
  );
}

export function resolveDepartmentAccess(options: {
  profile?: Partial<UserProfile> | null;
}): DepartmentAccessPolicy {
  const isCeo = Boolean(options.profile?.is_ceo) || isCeoPosition(options.profile?.position_title);
  const rawTitle = String(options.profile?.position_title ?? '').trim();
  return {
    isCeo,
    assignedDepartment: normalizeDepartmentId(options.profile?.department),
    positionTitle: !hasNoPosition(rawTitle) ? rawTitle : isCeo ? 'CEO' : 'Member',
  };
}

/** The name of a department, or of a unit beside them, made from its key (docs/decisions/0048). */
export function unitLabel(key: string): string {
  return CANONICAL_DEPARTMENTS.find((d) => d.id === key)?.label ?? `${key.charAt(0).toUpperCase()}${key.slice(1)} Team`;
}
