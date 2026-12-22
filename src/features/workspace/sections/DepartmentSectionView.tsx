import React from 'react';
import { Lock } from 'lucide-react';
import type { WorkspaceSection, WorkspaceUploadSummaryRow } from '../../../lib/workspaceNav';
import type { UserProfile } from '../../../types/database';
import { useDepartmentSectionController } from '../departmentSection.controller';
import type { DepartmentSectionLabels } from '../departmentSection.types';
import { DepartmentAnalyticsPane } from './DepartmentAnalyticsPane';
import { DepartmentMembersPane } from './DepartmentMembersPane';
import { DepartmentPlaybookPane } from './DepartmentPlaybookPane';
import { DepartmentResourcesPane } from './DepartmentResourcesPane';
import { DepartmentSidebar } from './DepartmentSidebar';

export interface DepartmentSectionViewProps {
  rows: WorkspaceUploadSummaryRow[];
  isAdmin: boolean;
  displayName: string;
  userId?: string | null;
  userEmail?: string | null;
  profile?: UserProfile | null;
  onNavigateSection: (section: WorkspaceSection) => void;
  labels: DepartmentSectionLabels;
}

export const DepartmentSectionView: React.FC<DepartmentSectionViewProps> = ({
  rows,
  isAdmin,
  displayName,
  userId,
  userEmail,
  profile,
  onNavigateSection,
  labels,
}) => {
  const ctrl = useDepartmentSectionController({
    rows,
    isAdmin,
    displayName,
    userId,
    userEmail,
    profile,
  });

  return (
    <div>
      <div className="pb-5 border-b border-zinc-200 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-black leading-tight">
            Department
          </h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Department resources, review queues, and operating decisions.
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-zinc-200 bg-[#FAFAFA] text-[11px] font-medium text-zinc-700 self-start sm:self-auto shrink-0">
          {!ctrl.access.canAccessAllDepartments && <Lock className="w-3 h-3 text-zinc-500 shrink-0" />}
          <span>
            {ctrl.access.canAccessAllDepartments
              ? 'CEO · All 5 Departments'
              : ctrl.access.positionTitle === 'Member'
                ? 'Member'
                : `${ctrl.activeDeptDef.label} · ${ctrl.access.positionTitle}`}
          </span>
        </span>
      </div>

      <div className="flex flex-col lg:flex-row min-w-0">
        <DepartmentSidebar
          departmentsHeading={labels.departmentsHeading}
          access={ctrl.access}
          effectiveDepartmentId={ctrl.effectiveDepartmentId}
          activeDeptLabel={ctrl.activeDeptDef.label}
          resourcesHeading={ctrl.activeDeptDef.resourcesHeading}
          effectiveResource={ctrl.effectiveResource}
          memberSearchOpen={ctrl.memberSearchOpen}
          memberSearchQuery={ctrl.memberSearchQuery}
          filteredMembers={ctrl.filteredMembers}
          selectedMemberId={ctrl.selectedMember?.id}
          onSelectDepartment={ctrl.setSelectedDepartmentId}
          onSelectResource={ctrl.setSelectedResource}
          onToggleMemberSearch={ctrl.toggleMemberSearch}
          onMemberSearchQueryChange={ctrl.setMemberSearchQuery}
          onSelectMember={ctrl.selectMember}
        />

        <div className="flex-1 min-w-0 py-6 lg:pl-8">
          {ctrl.effectiveResource === 'analytics' ? (
            <DepartmentAnalyticsPane analyticsSummary={ctrl.analyticsSummary} />
          ) : ctrl.effectiveResource === 'playbook' ? (
            <DepartmentPlaybookPane
              playbookView={ctrl.playbookView}
              downloadPdfLabel={labels.downloadPdfLabel}
              getPlaybookPageSubtitle={labels.getPlaybookPageSubtitle}
              canManageResources={ctrl.access.canManageResources}
              playbookDownloading={ctrl.playbookDownloading}
              playbookUploading={ctrl.playbookUploading}
              playbookStatusNote={ctrl.playbookStatusNote}
              playbookInputRef={ctrl.playbookInputRef}
              onDownload={() => void ctrl.handleDownloadPlaybookPdf()}
              onUploadFile={(e) => void ctrl.handleUploadPlaybookPdf(e)}
            />
          ) : ctrl.effectiveResource === 'members' && ctrl.selectedMember ? (
            <DepartmentMembersPane
              selectedMember={ctrl.selectedMember}
              departmentRankLabel={labels.departmentRankLabel}
              acceptedWorkLabel={labels.acceptedWorkLabel}
            />
          ) : (
            <DepartmentResourcesPane
              departmentId={ctrl.effectiveDepartmentId}
              departmentLabel={ctrl.activeDeptDef.label}
              departmentDescription={ctrl.activeDeptDef.description}
              effectiveResource={ctrl.effectiveResource}
              activeResourceLabel={ctrl.activeResourceLabel}
              activeResourceItems={ctrl.activeResourceItems}
              onNavigateSection={onNavigateSection}
            />
          )}
        </div>
      </div>
    </div>
  );
};
