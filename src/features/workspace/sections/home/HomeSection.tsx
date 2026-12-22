import React from 'react';
import { Banner } from '../../../../components/formControls';
import { getGreetingByHour, type WorkspaceSection } from '../../../../lib/workspaceNav';
import { firstName, waitingItems } from '../../today.model';
import { useWorkspaceToday } from '../../today.controller';
import { useWorkSectionController } from '../../workSection.controller';
import { formatDay } from '../../workSection.model';
import type { WorkNavTabId } from '../../workspace.types';
import type { WorkspaceSectionSharedProps } from '../../workspaceFormats';
import { WorkTodayCard } from '../WorkTodayCard';
import { AttendanceButton } from './AttendanceButton';
import { LastDays, QuickActions, WaitingForYou, YourWork } from './HomeLists';
import { TodayNumbers, UnitsToday, UploadsChart } from './HomeNumbers';

export interface HomeSectionProps extends WorkspaceSectionSharedProps {
  waitingSignups: number;
  onOpen: (section: WorkspaceSection, tab?: WorkNavTabId) => void;
}

/** The first page. People who run something see the company and what waits for them; a member sees their own day. */
export const HomeSection: React.FC<HomeSectionProps> = (props) => {
  const ctrl = useWorkSectionController({ ...props, workTasks: props.workTasks ?? [], attendanceRecords: props.attendanceRecords ?? [], leaveRequests: props.leaveRequests ?? [] });
  const { today, error } = useWorkspaceToday(props.userId, ctrl.isMarkedToday);
  const runs = today ? today.scope !== null : props.isAdmin;
  const waiting = today ? waitingItems(today, props.waitingSignups, ctrl.queue?.tasks.length ?? 0, ctrl.queue?.leaves.length ?? 0) : null;
  const openWork = (tab: WorkNavTabId) => props.onOpen('work', tab);

  return (
    <div className="mx-auto min-w-0 max-w-[1040px]">
      <header>
        <p className="text-[13px] font-medium text-zinc-600">{formatDay(ctrl.todayKey, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h1 className="mt-1 break-words text-[27px] font-bold leading-tight tracking-tight text-black sm:text-[32px]">
          {getGreetingByHour().replace(/ \w/, (c) => c.toLowerCase())}{!props.isResolvingProfile && `, ${firstName(props.displayName)}`}
        </h1>
      </header>
      {error && <div className="mt-5"><Banner banner={{ kind: 'err', text: error }} /></div>}

      {runs ? (
        <div className="mt-6 space-y-7">
          <AttendanceButton ctrl={ctrl} />
          <TodayNumbers today={today} waiting={waiting?.reduce((n, i) => n + i.count, 0) ?? null} />
          <div className="grid gap-9 lg:grid-cols-2 lg:gap-x-12">
            <div className="min-w-0 space-y-9">
              {today?.uploads && <UploadsChart days={today.uploads} />}
              {today?.units && today.units.length > 0 && <UnitsToday units={today.units} />}
              {today?.scope === 'unit' && <LastDays ctrl={ctrl} />}
            </div>
            <div className="min-w-0 space-y-9">
              {waiting && <WaitingForYou items={waiting} onOpen={props.onOpen} />}
              <YourWork tasks={ctrl.myTasks} onOpen={openWork} />
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-6 grid gap-7 lg:grid-cols-2 lg:gap-x-12">
          <div className="min-w-0 space-y-7">
            <div className="space-y-3">
              <WorkTodayCard ctrl={ctrl} />
              <QuickActions onOpen={openWork} />
            </div>
            <YourWork tasks={ctrl.myTasks} onOpen={openWork} />
          </div>
          <LastDays ctrl={ctrl} />
        </div>
      )}
    </div>
  );
};
