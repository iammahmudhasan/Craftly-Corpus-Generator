import type { DepartmentId, UserProfile } from '../../types/database';
import {
  buildAttendanceSummary,
  buildPerformanceMetrics,
  type WorkspaceUploadSummaryRow,
} from '../../lib/workspaceNav';
import {
  CANONICAL_DEPARTMENTS,
  DEFAULT_DEPARTMENT_ROSTER,
  DEPARTMENT_RESOURCE_TABS,
} from './departments.constants';
import { DEFAULT_DEPARTMENT_RESOURCES } from './departmentResources.constants';
import type {
  DepartmentAccessPolicy,
  DepartmentAnalyticsSummary,
  DepartmentDefinition,
  DepartmentMemberRecord,
  DepartmentResourceItem,
  LiveDepartmentMemberRow,
} from './departments.types';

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

/** Detect leadership / head / manager titles allowed to view team rosters and applicants. */
export function isLeadershipPosition(positionTitle: unknown): boolean {
  const normalized = String(positionTitle || '')
    .trim()
    .toLowerCase();
  if (!normalized) return false;
  return /\b(ceo|coo|cfo|cmo|cto|chief|head|lead|director|manager|officer)\b/.test(normalized);
}

/** Compute effective department visibility, tabs, and management privileges. */
export function resolveDepartmentAccess(options: {
  profile?: Partial<UserProfile> | null;
  isAdmin: boolean;
  displayName?: string | null;
}): DepartmentAccessPolicy {
  const rawIsCeo = Boolean(options.profile?.is_ceo) || isCeoPosition(options.profile?.position_title);
  const assignedDepartment = normalizeDepartmentId(options.profile?.department);
  const assignedDef = getDepartmentDefinition(assignedDepartment);

  const rawTitle =
    typeof options.profile?.position_title === 'string' && options.profile.position_title.trim()
      ? options.profile.position_title.trim()
      : '';

  let positionTitle = rawTitle;
  if (!positionTitle || positionTitle.toLowerCase() === 'contributor') {
    if (rawIsCeo) {
      positionTitle = 'Interim CEO';
    } else if (options.isAdmin) {
      const lowerName = String(options.displayName || options.profile?.full_name || '').toLowerCase();
      positionTitle =
        assignedDepartment === 'operations' && lowerName.includes('mahmud')
          ? 'Interim CEO'
          : assignedDef.leadTitle;
    } else {
      positionTitle = 'Contributor';
    }
  }

  const isDepartmentLead =
    rawIsCeo || options.isAdmin || isLeadershipPosition(positionTitle);

  const visibleDepartments = rawIsCeo ? CANONICAL_DEPARTMENTS : [assignedDef];
  const allowedResourceTabs = isDepartmentLead
    ? DEPARTMENT_RESOURCE_TABS
    : DEPARTMENT_RESOURCE_TABS.filter((tab) => tab.id !== 'applicants');

  return {
    isCeo: rawIsCeo,
    isDepartmentLead,
    assignedDepartment,
    positionTitle,
    visibleDepartments,
    allowedResourceTabs,
    canAccessAllDepartments: rawIsCeo,
    canViewAllDepartmentMembers: isDepartmentLead,
    canManageResources: rawIsCeo || options.isAdmin,
    canAccessDepartment: (departmentId: DepartmentId) =>
      rawIsCeo || departmentId === assignedDepartment,
  };
}

/** Build ordered member roster for the selected department view. */
export function buildDepartmentMembersForView(options: {
  departmentId: DepartmentId;
  access: DepartmentAccessPolicy;
  currentUserId?: string | null;
  currentUserName: string;
  currentUserEmail?: string | null;
  liveMembers?: LiveDepartmentMemberRow[];
  uploadRows?: WorkspaceUploadSummaryRow[];
}): DepartmentMemberRecord[] {
  const deptDef = getDepartmentDefinition(options.departmentId);
  const metrics = buildPerformanceMetrics(options.uploadRows ?? []);
  const attendance14 = buildAttendanceSummary(options.uploadRows ?? [], { days: 14 });
  const currentAttendancePct =
    attendance14.activeDaysCount > 0
      ? Number(((attendance14.activeDaysCount / 14) * 100).toFixed(1))
      : 100.0;

  const mappedLive: DepartmentMemberRecord[] = (options.liveMembers ?? [])
    .filter((row) => normalizeDepartmentId(row.department ?? options.departmentId) === options.departmentId)
    .map((row, idx) => {
      const isCurrent = Boolean(options.currentUserId && row.id === options.currentUserId);
      const name =
        (row.full_name && row.full_name.trim()) ||
        row.email?.split('@')[0] ||
        (isCurrent ? options.currentUserName : `Member ${idx + 1}`);
      const posTitle =
        (row.position_title && row.position_title.trim()) ||
        (row.is_ceo
          ? 'Chief Executive Officer'
          : row.role === 'admin'
          ? deptDef.leadTitle
          : 'Contributor');

      return {
        id: row.id,
        name,
        positionTitle: posTitle,
        departmentId: options.departmentId,
        departmentLabel: row.is_ceo ? 'Craftly' : deptDef.label,
        rank: idx + 1,
        performanceScore: isCurrent && metrics.performanceSignalPct > 0 ? metrics.performanceSignalPct : Math.max(55, 82 - idx * 4),
        applicationScore: 49,
        attendancePct: isCurrent && attendance14.activeDaysCount > 0 ? currentAttendancePct : Math.max(75, 100 - idx * 5),
        presentDays: isCurrent && attendance14.activeDaysCount > 0 ? attendance14.activeDaysCount : Math.max(5, 10 - idx),
        acceptedWorkDays: isCurrent && metrics.distinctTaskDays > 0 ? metrics.distinctTaskDays : Math.max(1, 3 - idx),
        managerName: row.is_ceo ? 'Board / Executive' : deptDef.defaultManager,
        lastActiveLabel: isCurrent ? 'Active session' : 'Recent cycle',
        contactLabel: row.email || 'Workspace Directory',
        isCurrentUser: isCurrent,
      };
    });

  const buildCurrentMemberRecord = (fallbackContact: string): DepartmentMemberRecord => ({
    id: options.currentUserId || 'current-member',
    name: options.currentUserName,
    positionTitle: options.access.positionTitle,
    departmentId: options.departmentId,
    departmentLabel: options.access.isCeo ? 'Craftly' : deptDef.label,
    rank: 1,
    performanceScore: metrics.performanceSignalPct > 0 ? metrics.performanceSignalPct : 75,
    applicationScore: 49,
    attendancePct: attendance14.activeDaysCount > 0 ? currentAttendancePct : 100.0,
    presentDays: attendance14.activeDaysCount > 0 ? attendance14.activeDaysCount : 1,
    acceptedWorkDays: metrics.distinctTaskDays,
    managerName: deptDef.defaultManager,
    lastActiveLabel: 'Active session',
    contactLabel: options.currentUserEmail || fallbackContact,
    isCurrentUser: true,
  });

  if (!options.access.canViewAllDepartmentMembers) {
    const selfLive = mappedLive.find((m) => m.isCurrentUser);
    return [selfLive ?? buildCurrentMemberRecord('Workspace Directory')];
  }

  if (mappedLive.length > 0) {
    const hasCurrent = mappedLive.some((m) => m.isCurrentUser);
    if (!hasCurrent && options.departmentId === options.access.assignedDepartment && options.currentUserId) {
      mappedLive.unshift(buildCurrentMemberRecord('WhatsApp'));
    }
    return mappedLive.map((m, idx) => ({ ...m, rank: idx + 1 }));
  }

  const fallbackList = (DEFAULT_DEPARTMENT_ROSTER[options.departmentId] ?? []).map((entry) => ({
    ...entry,
    departmentId: options.departmentId,
    departmentLabel: isCeoPosition(entry.positionTitle) ? 'Craftly' : deptDef.label,
    isCurrentUser:
      entry.name.trim().toLowerCase() === options.currentUserName.trim().toLowerCase(),
  }));

  if (
    options.departmentId === options.access.assignedDepartment &&
    !fallbackList.some((m) => m.isCurrentUser)
  ) {
    return [
      buildCurrentMemberRecord('WhatsApp'),
      ...fallbackList.map((m, idx) => ({ ...m, rank: idx + 2 })),
    ];
  }

  return fallbackList;
}

/** Build filtered projects, applicants, playbooks, and blockers for a department. */
export function buildDepartmentResourcesForView(options: {
  departmentId: DepartmentId;
  access: DepartmentAccessPolicy;
  liveResources?: DepartmentResourceItem[];
  uploadRows?: WorkspaceUploadSummaryRow[];
}): DepartmentResourceItem[] {
  const base =
    options.liveResources && options.liveResources.length > 0
      ? options.liveResources
      : [...(DEFAULT_DEPARTMENT_RESOURCES[options.departmentId] ?? [])];

  const allowedTypes = new Set(options.access.allowedResourceTabs.map((t) => t.id));
  const filtered = base.filter((item) => allowedTypes.has(item.resourceType));

  if (options.departmentId === 'operations' && (options.uploadRows?.length ?? 0) > 0) {
    const metrics = buildPerformanceMetrics(options.uploadRows ?? []);
    return filtered.map((item) => {
      if (item.id === 'ops-proj-1') {
        return {
          ...item,
          summary: `${metrics.totalActive.toLocaleString()} active archives · ${metrics.completedCount.toLocaleString()} completed · ${metrics.inTrainingCount.toLocaleString()} in training.`,
        };
      }
      if (item.id === 'ops-blk-1' && metrics.needsFixCount > 0) {
        return {
          ...item,
          summary: `${metrics.needsFixCount.toLocaleString()} archive(s) flagged Needs Fix awaiting contributor re-upload.`,
          status: 'Action Needed',
        };
      }
      return item;
    });
  }

  return filtered;
}

/** Compute aggregate performance, attendance, and workload counts for a department. */
export function buildDepartmentAnalytics(options: {
  departmentId: DepartmentId;
  members: DepartmentMemberRecord[];
  resources: DepartmentResourceItem[];
}): DepartmentAnalyticsSummary {
  const dept = getDepartmentDefinition(options.departmentId);
  const count = options.members.length;
  const avgPerformanceScore =
    count > 0
      ? Math.round(options.members.reduce((sum, m) => sum + m.performanceScore, 0) / count)
      : 0;
  const avgAttendancePct =
    count > 0
      ? Number((options.members.reduce((sum, m) => sum + m.attendancePct, 0) / count).toFixed(1))
      : 0;
  const totalAcceptedWorkDays = options.members.reduce((sum, m) => sum + m.acceptedWorkDays, 0);

  return {
    departmentLabel: dept.label,
    memberCount: count,
    avgPerformanceScore,
    avgAttendancePct,
    totalAcceptedWorkDays,
    activeProjectsCount: options.resources.filter((r) => r.resourceType === 'projects').length,
    openBlockersCount: options.resources.filter((r) => r.resourceType === 'blockers').length,
    applicantsCount: options.resources.filter((r) => r.resourceType === 'applicants').length,
  };
}
