import type { DepartmentId } from '../../types/database';

export type { DepartmentId };

export type DepartmentResourceType =
  | 'analytics'
  | 'members'
  | 'projects'
  | 'applicants'
  | 'playbook'
  | 'blockers';

export interface DepartmentDefinition {
  id: DepartmentId;
  label: string;
  resourcesHeading: string;
  leadTitle: string;
  description: string;
  defaultManager: string;
}

export interface DepartmentAccessPolicy {
  isCeo: boolean;
  isDepartmentLead: boolean;
  assignedDepartment: DepartmentId;
  positionTitle: string;
  visibleDepartments: readonly DepartmentDefinition[];
  allowedResourceTabs: readonly { id: DepartmentResourceType; label: string }[];
  canAccessAllDepartments: boolean;
  canViewAllDepartmentMembers: boolean;
  canManageResources: boolean;
  canAccessDepartment: (departmentId: DepartmentId) => boolean;
}

export interface DepartmentMemberRecord {
  id: string;
  name: string;
  positionTitle: string;
  departmentId: DepartmentId;
  departmentLabel: string;
  rank: number;
  performanceScore: number;
  applicationScore: number;
  attendancePct: number;
  presentDays: number;
  acceptedWorkDays: number;
  managerName: string;
  lastActiveLabel: string;
  contactLabel: string;
  contactHref?: string | null;
  isCurrentUser?: boolean;
}

export interface DepartmentResourceItem {
  id: string;
  resourceType: Exclude<DepartmentResourceType, 'analytics' | 'members'>;
  title: string;
  summary: string;
  status: string;
  ownerName: string;
  updatedLabel: string;
}

export interface LiveDepartmentMemberRow {
  id: string;
  full_name?: string | null;
  email?: string | null;
  role?: string | null;
  department?: string | null;
  position_title?: string | null;
  is_ceo?: boolean;
  created_at?: string | null;
}

export interface LiveDepartmentPlaybookRow {
  department_id: DepartmentId;
  title?: string | null;
  subtitle?: string | null;
  filename?: string | null;
  storage_path?: string | null;
  file_size_bytes?: number | null;
  updated_at?: string | null;
}

export interface DepartmentPlaybookView {
  departmentId: DepartmentId;
  departmentLabel: string;
  pageSubtitle: string;
  handbookTitle: string;
  handbookSubtitle: string;
  filename: string;
  fileSizeBytes: number;
  fileSizeLabel: string;
  storagePath: string | null;
  isCustomUploaded: boolean;
}

export interface DepartmentAnalyticsSummary {
  departmentLabel: string;
  memberCount: number;
  avgPerformanceScore: number;
  avgAttendancePct: number;
  totalAcceptedWorkDays: number;
  activeProjectsCount: number;
  openBlockersCount: number;
  applicantsCount: number;
}
