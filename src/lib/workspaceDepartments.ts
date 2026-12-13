// Node-safe barrel for workspaceDepartments helpers and types;
// do not import React or browser-only services here (bundled directly by esbuild verification).
import {
  buildDepartmentPlaybookView as buildPlaybookView,
} from '../features/workspace/departmentPlaybook.model';
import type {
  DepartmentId,
  DepartmentPlaybookView,
  LiveDepartmentPlaybookRow,
} from '../features/workspace/departments.types';

export {
  CANONICAL_DEPARTMENTS,
  DEPARTMENT_RESOURCE_TABS,
} from '../features/workspace/departments.constants';

export {
  buildDepartmentAnalytics,
  buildDepartmentMembersForView,
  buildDepartmentResourcesForView,
  getDepartmentDefinition,
  isCeoPosition,
  isLeadershipPosition,
  normalizeDepartmentId,
  resolveDepartmentAccess,
} from '../features/workspace/departments.model';

export {
  buildDepartmentHandbookPdfBytes,
  buildDepartmentPlaybookStoragePath,
} from '../features/workspace/departmentPlaybook.model';

export function buildDepartmentPlaybookView(options: {
  departmentId: DepartmentId;
  livePlaybook?: LiveDepartmentPlaybookRow | null;
}): DepartmentPlaybookView {
  return buildPlaybookView({
    ...options,
    pageSubtitle: 'Department operating guidance and field resources.',
  });
}

export type {
  DepartmentAccessPolicy,
  DepartmentAnalyticsSummary,
  DepartmentDefinition,
  DepartmentId,
  DepartmentMemberRecord,
  DepartmentPlaybookView,
  DepartmentResourceItem,
  DepartmentResourceType,
  LiveDepartmentMemberRow,
  LiveDepartmentPlaybookRow,
} from '../features/workspace/departments.types';
