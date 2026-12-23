import React from 'react';
import { getGreetingByHour } from '../../../lib/workspaceNav';
import { useWorkspaceToday } from '../today.controller';
import { firstName, lastDays, peopleDots } from '../today.model';
import type { WorkSectionController } from '../workSection.controller';
import { AttendanceButton } from './home/AttendanceButton';
import { WorkTodayCard } from './WorkTodayCard';

/** The black top of Work: who came today for people who run something, the own two weeks for a member. */
export const WorkCover: React.FC<{ ctrl: WorkSectionController; userId?: string | null; displayName: string; isAdmin: boolean; workKnown: boolean }> = ({ ctrl, userId, displayName, isAdmin, workKnown }) => {
  const { today } = useWorkspaceToday(userId, workKnown ? ctrl.isMarkedToday : null);
  const team = today ? today.scope === 'all' || (today.scope === 'unit' && (today.people ?? 0) > 0) : ctrl.canReviewTeamWork;
  const active = new Set(ctrl.unified.attendanceHistoryEntries.map((e) => e.dateKey));
  const own = lastDays(ctrl.todayKey, 14).map((d) => active.has(d));

  const present = today?.present;
  const people = today?.people ?? 0;
  const dots = peopleDots(present ?? 0, people);
  const filled = team ? Array.from({ length: dots.total }, (_, i) => i < dots.filled) : own;
  const value = team ? present?.toLocaleString('en-US') : workKnown ? own.filter(Boolean).length : undefined;
  const [line, line2] = team ? [`${today ? `of ${people.toLocaleString('en-US')} ` : ''}${(today ? today.scope === 'unit' : !isAdmin) ? 'people you lead' : 'people'}`, 'came to work today'] : ['of the last 14 days', 'you were at work'];

  return (
    <section className="theme-fixed -mx-4 -mt-6 rounded-b-[28px] bg-ink dark:bg-[#1c1c20] px-4 pb-7 pt-4 text-white sm:-mx-7 sm:-mt-8 sm:px-7 lg:mx-0 lg:mt-0 lg:rounded-[28px] lg:p-9">
      <h1 className="sr-only">Work</h1>
      <p className="break-words text-[17px] font-medium text-zinc-300">{getGreetingByHour().replace(/ \w/, (c) => c.toLowerCase())}, {firstName(displayName)}</p>
      <div className="mt-6 flex items-end gap-3">
        <span className="text-[76px] font-bold leading-[0.85] tracking-[-0.05em] tabular-nums">{value ?? <span className="block h-[65px] w-24 animate-pulse rounded-2xl bg-zinc-800 motion-reduce:animate-none" />}</span>
        <span className="text-[15px] leading-snug text-zinc-300">{line}<br />{line2}</span>
      </div>
      <div
        role="img"
        aria-label={`${value ?? ''} ${line} ${line2}`}
        className={`mt-6 grid gap-[7px] ${team ? 'min-h-[18px] grid-cols-16 lg:grid-cols-40' : 'grid-cols-14 lg:max-w-[440px]'}`}
      >
        {filled.map((on, i) => <span key={i} className={`aspect-square rounded-full ${on ? 'bg-white' : 'bg-zinc-700'}`} />)}
      </div>
      <div className="mt-6 text-black">{!workKnown ? null : ctrl.isMarkedToday ? <div className="lg:max-w-[440px]"><WorkTodayCard ctrl={ctrl} /></div> : <AttendanceButton ctrl={ctrl} onDark />}</div>
    </section>
  );
};
