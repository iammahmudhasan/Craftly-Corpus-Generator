import type { DepartmentId, UserProfile } from '../types/database';
import {
  buildAttendanceSummary,
  buildPerformanceMetrics,
  type WorkspaceUploadSummaryRow,
} from './workspaceNav';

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

export const CANONICAL_DEPARTMENTS: readonly DepartmentDefinition[] = [
  {
    id: 'operations',
    label: 'Operations',
    resourcesHeading: 'OPERATIONS RESOURCES',
    leadTitle: 'Chief Operational Officer',
    description: 'Delivery execution, corpus training workflows, and operating decisions.',
    defaultManager: 'Rayhan Habib Mohammad Shadhin',
  },
  {
    id: 'marketing',
    label: 'Marketing',
    resourcesHeading: 'MARKETING RESOURCES',
    leadTitle: 'Head of Marketing',
    description: 'Campaign execution, growth experiments, and channel attribution.',
    defaultManager: 'Chief Executive Officer',
  },
  {
    id: 'human_resources',
    label: 'Human Resources',
    resourcesHeading: 'HR RESOURCES',
    leadTitle: 'Head of People & HR',
    description: 'Talent pipelines, onboarding readiness, and contributor care.',
    defaultManager: 'Chief Executive Officer',
  },
  {
    id: 'finance',
    label: 'Finance',
    resourcesHeading: 'FINANCE RESOURCES',
    leadTitle: 'Head of Finance',
    description: 'Budget controls, payout reconciliation, and financial approvals.',
    defaultManager: 'Chief Executive Officer',
  },
  {
    id: 'public_relations',
    label: 'Public Relations',
    resourcesHeading: 'PUBLIC RELATIONS RESOURCES',
    leadTitle: 'Head of Public Relations',
    description: 'Press relations, external partnerships, and brand messaging.',
    defaultManager: 'Chief Executive Officer',
  },
] as const;

export const DEPARTMENT_RESOURCE_TABS: readonly {
  id: DepartmentResourceType;
  label: string;
}[] = [
  { id: 'analytics', label: 'Analytics' },
  { id: 'members', label: 'Members' },
  { id: 'projects', label: 'Projects' },
  { id: 'applicants', label: 'Applicants' },
  { id: 'playbook', label: 'Playbook' },
  { id: 'blockers', label: 'Blockers' },
] as const;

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

export function getDepartmentDefinition(departmentId: DepartmentId): DepartmentDefinition {
  return (
    CANONICAL_DEPARTMENTS.find((dept) => dept.id === departmentId) ?? CANONICAL_DEPARTMENTS[0]
  );
}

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

export function isLeadershipPosition(positionTitle: unknown): boolean {
  const normalized = String(positionTitle || '')
    .trim()
    .toLowerCase();
  if (!normalized) return false;
  return /\b(ceo|coo|cfo|cmo|cto|chief|head|lead|director|manager|officer)\b/.test(normalized);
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

const DEFAULT_DEPARTMENT_ROSTER: Record<
  DepartmentId,
  Array<Omit<DepartmentMemberRecord, 'departmentId' | 'departmentLabel'>>
> = {
  operations: [
    {
      id: 'ops-1',
      name: 'Mahmud Hasan',
      positionTitle: 'Interim CEO',
      rank: 1,
      performanceScore: 75,
      applicationScore: 49,
      attendancePct: 100.0,
      presentDays: 10,
      acceptedWorkDays: 3,
      managerName: 'Board / Executive',
      lastActiveLabel: 'Active today',
      contactLabel: 'WhatsApp',
    },
    {
      id: 'ops-2',
      name: 'Abu Bokor Siddik',
      positionTitle: 'Operations Specialist',
      rank: 2,
      performanceScore: 68,
      applicationScore: 46,
      attendancePct: 90.0,
      presentDays: 9,
      acceptedWorkDays: 2,
      managerName: 'Mahmud Hasan',
      lastActiveLabel: 'Recent cycle',
      contactLabel: 'Workspace Directory',
    },
    {
      id: 'ops-3',
      name: 'Ahnaf Tahmid Rafid',
      positionTitle: 'Quality & Corpus Analyst',
      rank: 3,
      performanceScore: 64,
      applicationScore: 44,
      attendancePct: 80.0,
      presentDays: 8,
      acceptedWorkDays: 2,
      managerName: 'Mahmud Hasan',
      lastActiveLabel: 'Recent cycle',
      contactLabel: 'Workspace Directory',
    },
  ],
  marketing: [
    {
      id: 'mkt-1',
      name: 'Marketing Lead',
      positionTitle: 'Head of Marketing',
      rank: 1,
      performanceScore: 78,
      applicationScore: 52,
      attendancePct: 95.0,
      presentDays: 12,
      acceptedWorkDays: 5,
      managerName: 'Chief Executive Officer',
      lastActiveLabel: 'Active cycle',
      contactLabel: 'Workspace Directory',
    },
    {
      id: 'mkt-2',
      name: 'Growth Strategist',
      positionTitle: 'Growth & Campaign Specialist',
      rank: 2,
      performanceScore: 71,
      applicationScore: 48,
      attendancePct: 88.0,
      presentDays: 9,
      acceptedWorkDays: 3,
      managerName: 'Head of Marketing',
      lastActiveLabel: 'Recent cycle',
      contactLabel: 'Workspace Directory',
    },
  ],
  human_resources: [
    {
      id: 'hr-1',
      name: 'People Operations Lead',
      positionTitle: 'Head of People & HR',
      rank: 1,
      performanceScore: 81,
      applicationScore: 55,
      attendancePct: 100.0,
      presentDays: 14,
      acceptedWorkDays: 6,
      managerName: 'Chief Executive Officer',
      lastActiveLabel: 'Active cycle',
      contactLabel: 'Workspace Directory',
    },
    {
      id: 'hr-2',
      name: 'Talent Coordinator',
      positionTitle: 'Talent & Onboarding Specialist',
      rank: 2,
      performanceScore: 70,
      applicationScore: 47,
      attendancePct: 92.0,
      presentDays: 11,
      acceptedWorkDays: 4,
      managerName: 'Head of People & HR',
      lastActiveLabel: 'Recent cycle',
      contactLabel: 'Workspace Directory',
    },
  ],
  finance: [
    {
      id: 'fin-1',
      name: 'Finance Controller',
      positionTitle: 'Head of Finance',
      rank: 1,
      performanceScore: 84,
      applicationScore: 54,
      attendancePct: 100.0,
      presentDays: 14,
      acceptedWorkDays: 6,
      managerName: 'Chief Executive Officer',
      lastActiveLabel: 'Active cycle',
      contactLabel: 'Workspace Directory',
    },
    {
      id: 'fin-2',
      name: 'Payout Analyst',
      positionTitle: 'Accounts & Payout Specialist',
      rank: 2,
      performanceScore: 73,
      applicationScore: 49,
      attendancePct: 90.0,
      presentDays: 10,
      acceptedWorkDays: 4,
      managerName: 'Head of Finance',
      lastActiveLabel: 'Recent cycle',
      contactLabel: 'Workspace Directory',
    },
  ],
  public_relations: [
    {
      id: 'pr-1',
      name: 'Communications Lead',
      positionTitle: 'Head of Public Relations',
      rank: 1,
      performanceScore: 79,
      applicationScore: 53,
      attendancePct: 96.0,
      presentDays: 13,
      acceptedWorkDays: 5,
      managerName: 'Chief Executive Officer',
      lastActiveLabel: 'Active cycle',
      contactLabel: 'Workspace Directory',
    },
    {
      id: 'pr-2',
      name: 'Brand Relations Associate',
      positionTitle: 'Media & Partner Relations',
      rank: 2,
      performanceScore: 69,
      applicationScore: 46,
      attendancePct: 86.0,
      presentDays: 9,
      acceptedWorkDays: 3,
      managerName: 'Head of Public Relations',
      lastActiveLabel: 'Recent cycle',
      contactLabel: 'Workspace Directory',
    },
  ],
};

const DEFAULT_DEPARTMENT_RESOURCES: Record<DepartmentId, DepartmentResourceItem[]> = {
  operations: [
    {
      id: 'ops-proj-1',
      resourceType: 'projects',
      title: 'Corpus Generator Serial 1..N Pipeline',
      summary: 'Contiguous ZIP ingestion, automatic canonical naming, and quality verification.',
      status: 'Active',
      ownerName: 'Operations Lead',
      updatedLabel: 'Live pipeline',
    },
    {
      id: 'ops-app-1',
      resourceType: 'applicants',
      title: 'Corpus Contributor Onboarding Cohort',
      summary: 'Review sample ZIP submissions against Craftly Alphabet R11.4 Prompt V22.',
      status: 'In Review',
      ownerName: 'Operations Review Desk',
      updatedLabel: 'Queue active',
    },
    {
      id: 'ops-play-1',
      resourceType: 'playbook',
      title: 'Standard Operating Checklist: Upload to Training',
      summary: 'Validate archive manifest, promote passed items to Training Queue, compact deletes.',
      status: 'Published',
      ownerName: 'Chief Operational Officer',
      updatedLabel: 'V22 standard',
    },
    {
      id: 'ops-blk-1',
      resourceType: 'blockers',
      title: 'Quality Check Re-submission Verification',
      summary: 'Monitor Needs Fix items requiring contributor re-upload before training promotion.',
      status: 'Monitored',
      ownerName: 'QA Desk',
      updatedLabel: 'Continuous',
    },
  ],
  marketing: [
    {
      id: 'mkt-proj-1',
      resourceType: 'projects',
      title: 'Craftly Launch Campaign & Contributor Outreach',
      summary: 'Coordinate multilingual creator showcases and community referral loops.',
      status: 'Active',
      ownerName: 'Head of Marketing',
      updatedLabel: 'Current sprint',
    },
    {
      id: 'mkt-app-1',
      resourceType: 'applicants',
      title: 'Content & Growth Strategist Pipeline',
      summary: 'Portfolio review for regional digital campaign specialists.',
      status: 'Screening',
      ownerName: 'Marketing Lead',
      updatedLabel: 'Open role',
    },
    {
      id: 'mkt-play-1',
      resourceType: 'playbook',
      title: 'Brand Positioning & Minimalist Visual Standards',
      summary: 'Guidelines for black-and-white product visuals, release notes, and case studies.',
      status: 'Published',
      ownerName: 'Marketing Desk',
      updatedLabel: 'Standard v1',
    },
    {
      id: 'mkt-blk-1',
      resourceType: 'blockers',
      title: 'Attribution Funnel Alignment',
      summary: 'Align landing signup attribution tags with contributor onboarding analytics.',
      status: 'Open',
      ownerName: 'Growth Ops',
      updatedLabel: 'In progress',
    },
  ],
  human_resources: [
    {
      id: 'hr-proj-1',
      resourceType: 'projects',
      title: 'Department Assignment & Role Onboarding',
      summary: 'Structured onboarding tracks across all five Craftly departments.',
      status: 'Active',
      ownerName: 'Head of People & HR',
      updatedLabel: 'Ongoing',
    },
    {
      id: 'hr-app-1',
      resourceType: 'applicants',
      title: 'Q4 Cross-Department Hiring Queue',
      summary: 'Candidate evaluations across Operations, Marketing, Finance, and PR.',
      status: 'In Review',
      ownerName: 'Talent Coordinator',
      updatedLabel: 'Active batch',
    },
    {
      id: 'hr-play-1',
      resourceType: 'playbook',
      title: 'Attendance & Performance Evidence Rubric',
      summary: 'Criteria for 14-day attendance rhythm and accepted work verification.',
      status: 'Published',
      ownerName: 'People Operations',
      updatedLabel: 'Policy 1.0',
    },
    {
      id: 'hr-blk-1',
      resourceType: 'blockers',
      title: 'Role Title Standardization Across Teams',
      summary: 'Audit department lead and member position titles in user directory.',
      status: 'Tracked',
      ownerName: 'People Ops',
      updatedLabel: 'This week',
    },
  ],
  finance: [
    {
      id: 'fin-proj-1',
      resourceType: 'projects',
      title: 'Contributor Payout & Batch Ledger',
      summary: 'Reconcile verified corpus completions with monthly contributor disbursement schedules.',
      status: 'Active',
      ownerName: 'Head of Finance',
      updatedLabel: 'Monthly cycle',
    },
    {
      id: 'fin-app-1',
      resourceType: 'applicants',
      title: 'Junior Financial Analyst Evaluation',
      summary: 'Technical spreadsheet and audit case review for incoming candidates.',
      status: 'Shortlisted',
      ownerName: 'Finance Controller',
      updatedLabel: 'In review',
    },
    {
      id: 'fin-play-1',
      resourceType: 'playbook',
      title: 'Expense Approval & Vendor Settlement Policy',
      summary: 'Dual sign-off flow between Department Head and CEO for cloud/compute spend.',
      status: 'Published',
      ownerName: 'Finance',
      updatedLabel: 'Approved',
    },
    {
      id: 'fin-blk-1',
      resourceType: 'blockers',
      title: 'Compute Storage Reconciliation',
      summary: 'Verify monthly storage usage alignment after corpus compaction runs.',
      status: 'Monitored',
      ownerName: 'Payout Analyst',
      updatedLabel: 'Scheduled',
    },
  ],
  public_relations: [
    {
      id: 'pr-proj-1',
      resourceType: 'projects',
      title: 'Bangla AI Typographic Research Briefing',
      summary: 'Prepare press kit and partner brief highlighting Craftly Alphabet R11.4 milestones.',
      status: 'Active',
      ownerName: 'Head of Public Relations',
      updatedLabel: 'Drafting',
    },
    {
      id: 'pr-app-1',
      resourceType: 'applicants',
      title: 'External Communications Associate',
      summary: 'Writing sample evaluation and bilingual press drafting assessment.',
      status: 'In Review',
      ownerName: 'Communications Lead',
      updatedLabel: 'Active',
    },
    {
      id: 'pr-play-1',
      resourceType: 'playbook',
      title: 'External Statement & Media Response Guide',
      summary: 'Approval workflow with CEO sign-off prior to external partner announcements.',
      status: 'Published',
      ownerName: 'Public Relations',
      updatedLabel: 'Standard v1',
    },
    {
      id: 'pr-blk-1',
      resourceType: 'blockers',
      title: 'Partner Asset Clearance',
      summary: 'Awaiting final trademark permissions for external ecosystem showcase page.',
      status: 'Open',
      ownerName: 'Brand Relations',
      updatedLabel: 'Pending',
    },
  ],
};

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

  // Map live DB rows first if present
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
        managerName:
          row.is_ceo ? 'Board / Executive' : deptDef.defaultManager,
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

  // Non-leads/non-CEOs inside their assigned department without full roster visibility see their own profile entry scoped cleanly
  if (!options.access.canViewAllDepartmentMembers) {
    const selfLive = mappedLive.find((m) => m.isCurrentUser);
    return [selfLive ?? buildCurrentMemberRecord('Workspace Directory')];
  }

  if (mappedLive.length > 0) {
    // Ensure current user appears in their assigned department if viewing assigned department
    const hasCurrent = mappedLive.some((m) => m.isCurrentUser);
    if (!hasCurrent && options.departmentId === options.access.assignedDepartment && options.currentUserId) {
      mappedLive.unshift(buildCurrentMemberRecord('WhatsApp'));
    }
    return mappedLive.map((m, idx) => ({ ...m, rank: idx + 1 }));
  }

  // Fallback structured roster when live profiles roster isn't populated for this department yet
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

function formatPlaybookFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '38.1 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function escapePdfText(text: string): string {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

export function buildDepartmentPlaybookStoragePath(
  departmentId: DepartmentId,
  filename: string
): string {
  const safeBase =
    filename
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '') || `${departmentId}-Executive.pdf`;
  const normalized = safeBase.toLowerCase().endsWith('.pdf') ? safeBase : `${safeBase}.pdf`;
  return `${departmentId}/${normalized}`;
}

export function buildDepartmentHandbookPdfBytes(departmentId: DepartmentId): Uint8Array {
  const dept = getDepartmentDefinition(departmentId);
  const lines = [
    `Craftly Workspace - ${dept.label} Executive Handbook`,
    `Workspace product manual for ${dept.label} executives.`,
    `Department Lead Title: ${dept.leadTitle}`,
    `Scope: ${dept.description}`,
    `Review Cadence: 14-day attendance & verified work evidence.`,
    `Resource Views: Analytics, Members, Projects, Applicants, Playbook, Blockers.`,
    `Permissions: CEO has visibility across all 5 departments; department members work within assigned scope.`,
  ];

  const textOps = lines
    .map((line, index) => {
      const y = 740 - index * 24;
      const fontSize = index === 0 ? 15 : 11;
      return `BT /F1 ${fontSize} Tf 54 ${y} Td (${escapePdfText(line)}) Tj ET`;
    })
    .join('\n');

  const contentStream = `${textOps}\n`;
  const encoder = new TextEncoder();

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${encoder.encode(contentStream).length} >>\nstream\n${contentStream}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(encoder.encode(pdf).length);
    pdf += obj;
  }

  const xrefOffset = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return encoder.encode(pdf);
}

export function buildDepartmentPlaybookView(options: {
  departmentId: DepartmentId;
  livePlaybook?: LiveDepartmentPlaybookRow | null;
}): DepartmentPlaybookView {
  const dept = getDepartmentDefinition(options.departmentId);
  const generatedBytes = buildDepartmentHandbookPdfBytes(options.departmentId).length;
  const live =
    options.livePlaybook && options.livePlaybook.department_id === options.departmentId
      ? options.livePlaybook
      : null;

  const handbookTitle =
    (live?.title && live.title.trim()) || `${dept.label} Executive Handbook`;
  const handbookSubtitle =
    (live?.subtitle && live.subtitle.trim()) ||
    `Workspace product manual for ${dept.label} executives.`;
  const filename =
    (live?.filename && live.filename.trim()) || `${dept.label} Department - Executive.PDF`;
  const fileSizeBytes =
    typeof live?.file_size_bytes === 'number' && live.file_size_bytes > 0
      ? live.file_size_bytes
      : generatedBytes;

  return {
    departmentId: options.departmentId,
    departmentLabel: dept.label,
    pageSubtitle: 'Department operating guidance and field resources.',
    handbookTitle,
    handbookSubtitle,
    filename,
    fileSizeBytes,
    fileSizeLabel: formatPlaybookFileSize(fileSizeBytes),
    storagePath: live?.storage_path?.trim() || null,
    isCustomUploaded: Boolean(live?.storage_path?.trim()),
  };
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

export function buildDepartmentAnalytics(options: {
  departmentId: DepartmentId;
  members: DepartmentMemberRecord[];
  resources: DepartmentResourceItem[];
}): DepartmentAnalyticsSummary {
  const dept = getDepartmentDefinition(options.departmentId);
  const count = options.members.length;
  const avgPerformanceScore =
    count > 0
      ? Math.round(
          options.members.reduce((sum, m) => sum + m.performanceScore, 0) / count
        )
      : 0;
  const avgAttendancePct =
    count > 0
      ? Number(
          (
            options.members.reduce((sum, m) => sum + m.attendancePct, 0) / count
          ).toFixed(1)
        )
      : 0;
  const totalAcceptedWorkDays = options.members.reduce(
    (sum, m) => sum + m.acceptedWorkDays,
    0
  );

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
