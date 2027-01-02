import React from 'react';
import { Banner } from '../../../../components/formControls';
import { getGreetingByHour, type WorkspaceSection } from '../../../../lib/workspaceNav';
import { allUnits, firstName, waitingItems } from '../../today.model';
import { useWorkspaceToday } from '../../today.controller';
import { useWorkSectionController } from '../../workSection.controller';
import { formatDay } from '../../workSection.model';
import type { WorkNavTabId } from '../../workspace.types';
import type { WorkspaceSectionSharedProps } from '../../workspaceFormats';
import { WorkTodayCard } from '../WorkTodayCard';
import { AttendanceButton } from './AttendanceButton';
import { LastDays, WaitingForYou, YourWork } from './HomeLists';
import { Coming, TodayNumbers, UnitsToday, UploadsChart } from './HomeNumbers';
import { MyPresence } from './MyPresence';

export interface HomeSectionProps extends WorkspaceSectionSharedProps {
  /** Null while the count is not here yet. */
  waitingSignups: number | null;
  onOpen: (section: WorkspaceSection, tab?: WorkNavTabId) => void;
}

/** The first page. People who run something see the company and what waits for them; a member sees their own attendance. */
export const HomeSection: React.FC<HomeSectionProps> = (props) => {
  const ctrl = useWorkSectionController({ ...props, workTasks: props.workTasks ?? [], attendanceRecords: props.attendanceRecords ?? [], leaveRequests: props.leaveRequests ?? [] });
  const { today, error } = useWorkspaceToday(props.userId, props.workKnown ? ctrl.isMarkedToday : null);
  // Before the first answer on a device the position says which page this will be.
  const scope = today ? today.scope : !ctrl.canReviewTeamWork ? null : props.isAdmin ? 'all' : 'unit';
  const coming = !error;
  const waiting = today && props.workKnown && props.waitingSignups !== null ? waitingItems(today, props.waitingSignups, ctrl.queue?.tasks.length ?? 0, ctrl.queue?.leaves.length ?? 0) : null;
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

      {props.isResolvingProfile ? (
        <Coming className="mt-6 h-[84px]" />
      ) : scope !== null ? (
        <div className="mt-6 space-y-7">
          {props.workKnown && (scope === 'unit' && ctrl.isMarkedToday ? <div className="lg:max-w-[440px]"><WorkTodayCard ctrl={ctrl} /></div> : <AttendanceButton ctrl={ctrl} />)}
          <TodayNumbers today={today} waiting={waiting?.reduce((n, i) => n + i.count, 0) ?? null} leads={scope === 'unit'} coming={coming} />
          <div className="grid gap-9 lg:grid-cols-2 lg:gap-x-12">
            <div className="min-w-0 space-y-9">
              {scope === 'all' && (today?.uploads || coming) && <UploadsChart days={today?.uploads} />}
              {scope === 'all' && (today?.units || coming) && <UnitsToday units={today?.units && allUnits(today.units)} />}
              {scope === 'unit' && props.workKnown && <LastDays ctrl={ctrl} />}
            </div>
            <div className="min-w-0 space-y-9">
              {(waiting || coming) && <WaitingForYou items={waiting} onOpen={props.onOpen} />}
              <YourWork tasks={props.workKnown ? ctrl.myTasks : null} onOpen={openWork} />
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {props.workKnown && !ctrl.isMarkedToday && <WorkTodayCard ctrl={ctrl} />}
          {!props.workKnown && <Coming className="h-[420px]" />}
          {props.workKnown && <MyPresence markedDays={(props.attendanceRecords ?? []).filter((a) => a.user_id === props.userId).map((a) => a.attendance_date)} todayKey={ctrl.todayKey} />}
        </div>
      )}
    </div>
  );
};
