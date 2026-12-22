import React from 'react';
import type { WorkspaceUploadSummaryRow } from '../../../lib/workspaceNav';
import {
  WORK_ACTIONS_NAV,
  WORK_RECORDS_NAV,
  type WorkAttendanceRecord,
  type WorkLeaveRequestRecord,
  type WorkTaskRecord,
} from '../../../lib/workspaceWork';
import type { UserProfile } from '../../../types/database';
import { useWorkSectionController } from '../workSection.controller';
import type { WorkSectionLabels } from '../workSection.types';
import { WorkHistoryPane } from './WorkHistoryPane';
import { WorkLeavePane } from './WorkLeavePane';
import { WorkSubmitTaskPane } from './WorkSubmitTaskPane';

export interface WorkSectionViewProps {
  rows: WorkspaceUploadSummaryRow[];
  isAdmin: boolean;
  displayName: string;
  userId?: string | null;
  profile?: UserProfile | null;
  workTasks?: WorkTaskRecord[];
  attendanceRecords?: WorkAttendanceRecord[];
  leaveRequests?: WorkLeaveRequestRecord[];
  onWorkTasksChange?: (next: WorkTaskRecord[]) => void;
  onWorkAttendanceChange?: (next: WorkAttendanceRecord[]) => void;
  onWorkLeavesChange?: (next: WorkLeaveRequestRecord[]) => void;
  labels: WorkSectionLabels;
}

export const WorkSectionView: React.FC<WorkSectionViewProps> = ({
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
  labels,
}) => {
  const ctrl = useWorkSectionController({
    rows,
    isAdmin,
    displayName,
    userId,
    profile,
    workTasks,
    attendanceRecords,
    leaveRequests,
    onWorkTasksChange,
    onWorkAttendanceChange,
    onWorkLeavesChange,
  });

  return (
    <div className="min-w-0">
      <div className="border-b border-zinc-200 pb-5">
        <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-black">Work</h1>
        <p className="mt-1 text-[13px] text-zinc-500">{labels.subtitle}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[224px_minmax(0,1fr)] min-w-0">
        <aside className="border-b lg:border-b-0 lg:border-r border-zinc-200 lg:pr-4">
          <div className="py-4 border-b border-zinc-200">
            <p className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              {labels.actionsHeading}
            </p>
            <div className="space-y-1">
              {WORK_ACTIONS_NAV.map((item) => {
                const isActive = ctrl.activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => ctrl.setActiveTab(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full text-left px-3.5 py-2.5 rounded-lg text-[13px] transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#09090B] text-white font-semibold'
                        : 'text-zinc-800 hover:bg-zinc-100 font-medium'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="py-4 border-b lg:border-b-0 border-zinc-200">
            <p className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              {labels.myRecordsHeading}
            </p>
            <div className="space-y-1">
              {WORK_RECORDS_NAV.map((item) => {
                const isActive = ctrl.activeTab === item.id;
                const isMutedAttendance =
                  item.id === 'attendance-marked' && !isActive && ctrl.isMarkedToday;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => ctrl.setActiveTab(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full text-left px-3.5 py-2.5 rounded-lg text-[13px] transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#09090B] text-white font-semibold'
                        : isMutedAttendance
                        ? 'text-zinc-400 hover:text-black hover:bg-zinc-100 font-medium'
                        : 'text-zinc-800 hover:bg-zinc-100 font-medium'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        <div className="pt-6 lg:pl-7 min-w-0">
          {ctrl.activeTab === 'submit-task' && (
            <WorkSubmitTaskPane
              heading={labels.submitTaskHeading}
              uploadFilesLabel={labels.uploadFilesLabel}
              taskNotes={ctrl.taskNotes}
              selectedFiles={ctrl.selectedFiles}
              submittingTask={ctrl.submittingTask}
              taskBanner={ctrl.taskBanner}
              fileInputRef={ctrl.fileInputRef}
              onNotesChange={ctrl.setTaskNotes}
              onFilesSelected={ctrl.handleTaskFilesSelected}
              onRemoveFile={ctrl.removeSelectedFile}
              onSubmit={(e) => void ctrl.handleSubmitTask(e)}
              onDismissBanner={ctrl.dismissTaskBanner}
            />
          )}

          {ctrl.activeTab === 'request-leave' && (
            <WorkLeavePane
              heading={labels.requestLeaveHeading}
              leaveType={ctrl.leaveType}
              leaveStartDate={ctrl.leaveStartDate}
              leaveEndDate={ctrl.leaveEndDate}
              leaveReason={ctrl.leaveReason}
              submittingLeave={ctrl.submittingLeave}
              leaveBanner={ctrl.leaveBanner}
              leaveRequests={leaveRequests}
              userId={userId}
              canReviewTeamWork={ctrl.canReviewTeamWork}
              updatingLeaveId={ctrl.updatingLeaveId}
              onLeaveTypeChange={ctrl.setLeaveType}
              onLeaveStartDateChange={ctrl.setLeaveStartDate}
              onLeaveEndDateChange={ctrl.setLeaveEndDate}
              onLeaveReasonChange={ctrl.setLeaveReason}
              onSubmit={(e) => void ctrl.handleSubmitLeave(e)}
              onUpdateLeaveStatus={(id, status) => void ctrl.handleUpdateLeaveStatus(id, status)}
            />
          )}

          {(ctrl.activeTab === 'attendance-marked' ||
            ctrl.activeTab === 'task-history' ||
            ctrl.activeTab === 'attendance-history') && (
            <WorkHistoryPane
              activeTab={ctrl.activeTab}
              labels={labels}
              todayKey={ctrl.todayKey}
              isMarkedToday={ctrl.isMarkedToday}
              myTodayAttendance={ctrl.myTodayAttendance}
              attendanceStatus={ctrl.attendanceStatus}
              attendanceNote={ctrl.attendanceNote}
              markingAttendance={ctrl.markingAttendance}
              attendanceBanner={ctrl.attendanceBanner}
              userId={userId}
              canReviewTeamWork={ctrl.canReviewTeamWork}
              taskScopeFilter={ctrl.taskScopeFilter}
              visibleTasks={ctrl.visibleTasks}
              updatingTaskId={ctrl.updatingTaskId}
              unified={ctrl.unified}
              onAttendanceStatusChange={ctrl.setAttendanceStatus}
              onAttendanceNoteChange={ctrl.setAttendanceNote}
              onMarkAttendance={() => void ctrl.handleMarkAttendanceClick()}
              onTaskScopeFilterChange={ctrl.setTaskScopeFilter}
              onUpdateTaskStatus={(id, status) => void ctrl.handleUpdateTaskStatus(id, status)}
              onDownloadAttachment={(att) => void ctrl.handleDownloadWorkAttachment(att)}
            />
          )}
        </div>
      </div>
    </div>
  );
};
