import React from 'react';
import { CalendarCheck, CalendarOff, Files, ListChecks, Send, type LucideIcon } from 'lucide-react';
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
          <div role="tablist" aria-label="Work" className="grid auto-cols-fr grid-flow-col gap-1 rounded-2xl bg-zinc-100 p-1">
            {tabs.map(({ id, label }) => {
              const on = ctrl.activeTab === id;
              const Icon = ICONS[id];
              const count = id === 'review' ? waiting : 0;
              return (
                <button
                  key={id}
                  id={`work-tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  aria-controls="work-panel"
                  onClick={() => ctrl.setActiveTab(id)}
                  className={`relative flex min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl py-2.5 text-[11px] font-medium transition-colors sm:h-11 sm:flex-row sm:gap-2 sm:py-0 sm:text-[13px] ${on ? 'bg-[#09090B] text-white' : 'text-zinc-700 hover:text-black'}`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                  {label}
                  {count > 0 && (
                    <span className="absolute right-1.5 top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-red-600 px-1 text-[11px] font-semibold tabular-nums text-white sm:static" aria-label={`${count} waiting`}>
                      {count > 99 ? '99+' : count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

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
