import React from 'react';
import { Headphones, Terminal } from 'lucide-react';
import { PromptDownloadButton, usePromptUpdateStatus } from '../features/workspace';
export { TrainingSectionShell } from '../features/workspace/sections/TrainingSectionShell';
export { NotificationsSection } from '../features/workspace/sections/NotificationsSection';
import { ChatSection as ChatSectionView } from '../features/workspace/sections/ChatSection';
import { FeedbackSection as FeedbackSectionView } from '../features/workspace/sections/FeedbackSection';
import {
  HomeSectionView,
  type HomeSectionLabels,
} from '../features/workspace/sections/HomeSectionView';
import { WorkSectionView } from '../features/workspace/sections/WorkSectionView';
import type { WorkSectionLabels } from '../features/workspace/workSection.types';
import { DepartmentSectionView } from '../features/workspace/sections/DepartmentSectionView';
import type { DepartmentSectionLabels } from '../features/workspace/departmentSection.types';
import type { WorkspaceSection } from '../lib/workspaceNav';
import type { WorkspaceSectionSharedProps } from '../features/workspace/workspaceFormats';
export type { WorkspaceSectionSharedProps } from '../features/workspace/workspaceFormats';

export const ChatSection: React.FC<WorkspaceSectionSharedProps> = (props) => (
  <ChatSectionView
    {...props}
    placeholder="Write a message"
    switchUpLabel="Switch up to superior unit"
    switchDownLabel="Switch down to your own unit"
    bumpRpcName="bump_unit_chat_message"
    seenRpcName="mark_unit_chat_seen"
  />
);

export const FeedbackSection: React.FC<WorkspaceSectionSharedProps> = (props) => (
  <FeedbackSectionView
    {...props}
    sidebarHeading="FEEDBACK"
    subtitle="Bug reports and feature requests."
    realtimeChannel="workspace_feedback_realtime"
    realtimeEventType="postgres_changes"
  />
);

const HOME_SECTION_LABELS: HomeSectionLabels = {
  totalAttendanceLabel: 'Total Attendance',
  totalTaskDaysLabel: 'Total Task Days',
  performanceSignalLabel: 'Performance Signal',
  performanceGraphLabel: 'Performance Graph',
};

export const HomeSection: React.FC<WorkspaceSectionSharedProps> = ({
  rows,
  loading,
  isResolvingProfile,
  displayName,
  userId,
  workTasks = [],
  attendanceRecords = [],
}) => (
  <HomeSectionView
    rows={rows}
    loading={loading}
    isResolvingProfile={isResolvingProfile}
    displayName={displayName}
    userId={userId}
    workTasks={workTasks}
    attendanceRecords={attendanceRecords}
    labels={HOME_SECTION_LABELS}
  />
);

const WORK_SECTION_LABELS: WorkSectionLabels = {
  subtitle: 'Presence, task submissions, attendance, leave, and personal records.',
  actionsHeading: 'ACTIONS',
  myRecordsHeading: 'MY RECORDS',
  submitTaskHeading: 'Submit Task',
  requestLeaveHeading: 'Request Leave',
  attendanceMarkedHeading: 'Attendance Marked',
  taskHistoryHeading: 'Task History',
  attendanceHistoryHeading: 'Attendance History',
  uploadFilesLabel: 'Upload files',
};

export const WorkSection: React.FC<WorkspaceSectionSharedProps> = ({
  rows,
  isAdmin,
  displayName,
  userId,
  profile,
  workTasks = [],
  attendanceRecords = [],
  leaveRequests = [],
  onWorkTasksChange,
  onWorkAttendanceChange,
  onWorkLeavesChange,
}) => (
  <WorkSectionView
    rows={rows}
    isAdmin={isAdmin}
    displayName={displayName}
    userId={userId}
    profile={profile}
    workTasks={workTasks}
    attendanceRecords={attendanceRecords}
    leaveRequests={leaveRequests}
    onWorkTasksChange={onWorkTasksChange}
    onWorkAttendanceChange={onWorkAttendanceChange}
    onWorkLeavesChange={onWorkLeavesChange}
    labels={WORK_SECTION_LABELS}
  />
);

const DEPARTMENT_SECTION_LABELS: DepartmentSectionLabels = {
  departmentsHeading: 'DEPARTMENTS',
  departmentRankLabel: 'DEPARTMENT RANK',
  acceptedWorkLabel: 'Accepted work',
  downloadPdfLabel: 'Download PDF',
  getPlaybookPageSubtitle: (playbookView) => playbookView.pageSubtitle,
};

export const DepartmentSection: React.FC<WorkspaceSectionSharedProps> = ({
  rows,
  isAdmin,
  displayName,
  userId,
  userEmail,
  profile,
  onNavigateSection,
}) => (
  <DepartmentSectionView
    rows={rows}
    isAdmin={isAdmin}
    displayName={displayName}
    userId={userId}
    userEmail={userEmail}
    profile={profile}
    onNavigateSection={onNavigateSection}
    labels={DEPARTMENT_SECTION_LABELS}
  />
);

export const SupportSection: React.FC<{ onNavigateSection: (s: WorkspaceSection) => void }> = ({
  onNavigateSection,
}) => {
  const promptUpdate = usePromptUpdateStatus();
  const guides = [
    {
      title: 'Corpus Archive Packaging (.zip)',
      detail:
        'Upload valid .zip archives via Training → Corpus Generator. Multiple ZIPs can be selected at once without filename restrictions.',
    },
    {
      title: 'Canonical Disk Serial (1..N) & Contributor Index (1..K)',
      detail:
        'Uploads normalize automatically onto canonical disk serial names. A serial number is permanent: trash, restore or delete never renumbers other archives.',
    },
    {
      title: 'Prompt R12.1 Reference Specification',
      detail:
        'Download the official Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md specification (r12.1-zip/1 format & Addendum rules).',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <Headphones className="w-4 h-4 text-black shrink-0" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
              Support
            </span>
          </div>
          <h1 className="mt-1 text-2xl sm:text-[28px] font-bold tracking-tight text-black">
            Documentation & Support
          </h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Operational guides, specification downloads, and corpus workflow instructions.
          </p>
        </div>

        <PromptDownloadButton
          hasUpdate={promptUpdate.hasUpdate}
          statusKind={promptUpdate.statusKind}
          shortVersionTag={promptUpdate.shortVersionTag}
          onDownloaded={promptUpdate.markPromptDownloaded}
          label="Download Prompt R12.1 (.md)"
          variant="solid"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {guides.map((guide) => (
          <div key={guide.title} className="p-5 rounded-2xl border border-zinc-200 bg-white space-y-2">
            <h2 className="text-sm font-bold text-black">{guide.title}</h2>
            <p className="text-xs text-zinc-600 leading-relaxed">{guide.detail}</p>
          </div>
        ))}
      </div>

      <div className="p-5 rounded-2xl border border-zinc-200 bg-[#FAFAFA] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-black">Need to submit a corpus archive right now?</p>
          <p className="text-xs text-zinc-500 mt-0.5">
            Open Training to launch the Corpus Generator uploader and queue inspector.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigateSection('training')}
          className="px-4 py-2 rounded-lg border border-zinc-300 bg-white hover:border-black text-xs font-semibold text-black cursor-pointer self-start sm:self-auto whitespace-nowrap"
        >
          Go to Training
        </button>
      </div>
    </div>
  );
};

export const AgentSection: React.FC<{
  isAdmin: boolean;
  onNavigateSection: (s: WorkspaceSection) => void;
}> = ({ isAdmin, onNavigateSection }) => {
  const capabilities = [
    {
      title: 'Canonical Storage Renamer',
      status: 'Active',
      detail: 'Normalizes uploaded archives onto their permanent serial filenames automatically.',
    },
    {
      title: '1M-Scale SWR Snapshot Sync',
      status: 'Active',
      detail: 'Maintains instant cached dashboard state with delta keyset synchronization.',
    },
    {
      title: 'CLI API Key Provisioning',
      status: isAdmin ? 'Admin Ready' : 'Upload only',
      detail: isAdmin
        ? 'Scoped SHA-256 CLI tokens for automated training downloaders live under API & CLI.'
        : 'Create a personal upload-only key under API & CLI.',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-black">
            Agent & Automation
          </h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Background reconciliation workers, CLI automation access, and pipeline guards.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateSection('developer')}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap"
        >
          <Terminal className="w-3.5 h-3.5" />
          <span>{isAdmin ? 'Manage CLI keys' : 'Open API & CLI'}</span>
        </button>
      </div>

      <div className="rounded-2xl border border-zinc-200 bg-white divide-y divide-zinc-100">
        {capabilities.map((cap) => (
          <div key={cap.title} className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-black">{cap.title}</p>
              <p className="text-xs text-zinc-500 mt-0.5">{cap.detail}</p>
            </div>
            <span className="px-2.5 py-1 rounded-md border border-zinc-200 bg-[#FAFAFA] text-[11px] font-semibold text-black self-start sm:self-auto shrink-0">
              {cap.status}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
