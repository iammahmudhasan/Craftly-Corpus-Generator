import React from 'react';
import { CalendarCheck, CalendarOff, Files, ListChecks, Send, type LucideIcon } from 'lucide-react';
import { SegmentTabs } from '../../../components/formControls';
import { useWorkSectionController } from '../workSection.controller';
import { formatDay } from '../workSection.model';
import { WORK_TABS } from '../workspace.constants';
import type { WorkNavTabId } from '../workspace.types';
import type { WorkspaceSectionSharedProps } from '../workspaceFormats';
import { WorkAttendancePane, WorkStats } from './WorkAttendancePane';
import { WorkLeavePane } from './WorkLeavePane';
import { WorkMyWorkPane } from './WorkMyWorkPane';
import { WorkReviewPane } from './WorkReviewPane';
import { WorkSubmitPane } from './WorkSubmitPane';
import { WorkTodayCard } from './WorkTodayCard';

const ICONS: Record<WorkNavTabId, LucideIcon> = { submit: Send, 'my-work': Files, attendance: CalendarCheck, leave: CalendarOff, review: ListChecks };

export const WorkSectionView: React.FC<WorkspaceSectionSharedProps> = (props) => {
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
      <header>
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-black sm:text-[30px]">Work</h1>
        <p className="mt-1 text-sm text-zinc-600">{formatDay(ctrl.todayKey, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      </header>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-8">
        <aside className="lg:order-last lg:space-y-4">
          <WorkTodayCard ctrl={ctrl} />
          <div className="hidden lg:block"><WorkStats ctrl={ctrl} /></div>
        </aside>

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
            {ctrl.activeTab === 'my-work' && <WorkMyWorkPane ctrl={ctrl} />}
            {ctrl.activeTab === 'attendance' && <WorkAttendancePane ctrl={ctrl} />}
            {ctrl.activeTab === 'leave' && <WorkLeavePane ctrl={ctrl} />}
            {ctrl.activeTab === 'review' && <WorkReviewPane ctrl={ctrl} />}
          </div>
        </div>
      </div>
    </div>
  );
};
