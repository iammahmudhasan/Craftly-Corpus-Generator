import React from 'react';
import { CalendarCheck, CalendarOff, Files, ListChecks, Send, type LucideIcon } from 'lucide-react';
import { SegmentTabs } from '../../../components/formControls';
import { useWorkSectionController } from '../workSection.controller';
import { WORK_TABS } from '../workspace.constants';
import type { WorkNavTabId } from '../workspace.types';
import type { WorkspaceSectionSharedProps } from '../workspaceFormats';
import { WorkAttendancePane, WorkStats } from './WorkAttendancePane';
import { WorkLeavePane } from './WorkLeavePane';
import { WorkMyWorkPane } from './WorkMyWorkPane';
import { WorkReviewPane } from './WorkReviewPane';
import { WorkSubmitPane } from './WorkSubmitPane';
import { WorkCover } from './WorkCover';

const ICONS: Record<WorkNavTabId, LucideIcon> = { submit: Send, 'my-work': Files, attendance: CalendarCheck, leave: CalendarOff, review: ListChecks };

export const WorkSectionView: React.FC<WorkspaceSectionSharedProps & { firstTab?: WorkNavTabId }> = (props) => {
  const ctrl = useWorkSectionController({
    ...props,
    workTasks: props.workTasks ?? [],
    attendanceRecords: props.attendanceRecords ?? [],
    leaveRequests: props.leaveRequests ?? [],
  });
  const tabs = WORK_TABS.filter((t) => t.id !== 'review' || ctrl.canReviewTeamWork);
  const waiting = ctrl.queue ? ctrl.queue.tasks.length + ctrl.queue.leaves.length : 0;

  return (
    <div className="mx-auto min-w-0 max-w-[1040px]">
      <WorkCover ctrl={ctrl} userId={props.userId} displayName={props.displayName} isAdmin={props.isAdmin} workKnown={props.workKnown} />

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-8">
        <aside className="hidden lg:order-last lg:block"><WorkStats ctrl={ctrl} /></aside>

        <div className="min-w-0">
          <SegmentTabs
            name="work"
            label="Work"
            tabs={tabs.map((t) => ({ ...t, icon: ICONS[t.id], count: t.id === 'review' ? waiting : 0 }))}
            active={ctrl.activeTab}
            onSelect={ctrl.setActiveTab}
          />

          <div id="work-panel" role="tabpanel" aria-labelledby={`work-tab-${ctrl.activeTab}`} className="mt-5">
            {ctrl.activeTab === 'submit' && <WorkSubmitPane ctrl={ctrl} />}
            {!props.workKnown && ctrl.activeTab !== 'submit' && <p role="status" className="py-10 text-center text-sm text-zinc-600">Loading</p>}
            {props.workKnown && ctrl.activeTab === 'my-work' && <WorkMyWorkPane ctrl={ctrl} />}
            {props.workKnown && ctrl.activeTab === 'attendance' && <WorkAttendancePane ctrl={ctrl} />}
            {props.workKnown && ctrl.activeTab === 'leave' && <WorkLeavePane ctrl={ctrl} />}
            {props.workKnown && ctrl.activeTab === 'review' && <WorkReviewPane ctrl={ctrl} />}
          </div>
        </div>
      </div>
    </div>
  );
};
