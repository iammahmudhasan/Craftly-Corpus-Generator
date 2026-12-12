import type {
  DepartmentId,
  DepartmentPlaybookView,
  DepartmentResourceItem,
  DepartmentResourceType,
  resolveDepartmentAccess,
} from '../../lib/workspaceDepartments';
import type { WorkspaceSection } from '../../lib/workspaceNav';

export type ResolvedDepartmentAccess = ReturnType<typeof resolveDepartmentAccess>;

export interface DepartmentSectionLabels {
  departmentsHeading: string;
  departmentRankLabel: string;
  acceptedWorkLabel: string;
  downloadPdfLabel: string;
  getPlaybookPageSubtitle: (playbookView: DepartmentPlaybookView) => string;
}

export interface DepartmentAnalyticsSummary {
  departmentLabel: string;
  avgPerformanceScore: number;
  memberCount: number;
  avgAttendancePct: number;
  totalAcceptedWorkDays: number;
  openBlockersCount: number;
  activeProjectsCount: number;
}

export interface DepartmentMemberViewItem {
  id: string;
  name: string;
  positionTitle: string;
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
}

export interface DepartmentSidebarProps {
  departmentsHeading: string;
  access: ResolvedDepartmentAccess;
  effectiveDepartmentId: DepartmentId;
  activeDeptLabel: string;
  resourcesHeading: string;
  effectiveResource: DepartmentResourceType;
  memberSearchOpen: boolean;
  memberSearchQuery: string;
  filteredMembers: DepartmentMemberViewItem[];
  selectedMemberId?: string;
  onSelectDepartment: (deptId: DepartmentId) => void;
  onSelectResource: (res: DepartmentResourceType) => void;
  onToggleMemberSearch: () => void;
  onMemberSearchQueryChange: (q: string) => void;
  onSelectMember: (memberId: string) => void;
}

export interface DepartmentPlaybookPaneProps {
  playbookView: DepartmentPlaybookView;
  downloadPdfLabel: string;
  getPlaybookPageSubtitle: (playbookView: DepartmentPlaybookView) => string;
  canManageResources: boolean;
  playbookDownloading: boolean;
  playbookUploading: boolean;
  playbookStatusNote: string | null;
  playbookInputRef: React.RefObject<HTMLInputElement | null>;
  onDownload: () => void;
  onUploadFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

export interface DepartmentMembersPaneProps {
  selectedMember: DepartmentMemberViewItem;
  departmentRankLabel: string;
  acceptedWorkLabel: string;
}

export interface DepartmentResourcesPaneProps {
  departmentId: DepartmentId;
  departmentLabel: string;
  departmentDescription: string;
  effectiveResource: DepartmentResourceType;
  activeResourceLabel: string;
  activeResourceItems: DepartmentResourceItem[];
  onNavigateSection: (section: WorkspaceSection) => void;
}
