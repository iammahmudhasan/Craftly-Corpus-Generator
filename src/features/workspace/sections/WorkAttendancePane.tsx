import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { WorkSectionController } from '../workSection.controller';
import { formatDay, monthGrid, shiftMonth } from '../workSection.model';

export const WorkStats: React.FC<{ ctrl: WorkSectionController }> = ({ ctrl }) => (
  <dl className="grid grid-cols-3 divide-x divide-zinc-200 rounded-2xl border border-zinc-200 bg-white py-4">
    {(
      [
        ['Day streak', ctrl.unified.currentStreakDays],
        ['Active days', ctrl.unified.totalAttendanceDays],
        ['Days with work', ctrl.unified.totalTaskDays],
      ] as const
    ).map(([label, value]) => (
      <div key={label} className="flex flex-col-reverse justify-end px-2 text-center">
        <dt className="mt-1.5 text-[12px] leading-tight text-zinc-600">{label}</dt>
        <dd className="text-2xl font-bold leading-none tabular-nums text-black">{value}</dd>
      </div>
    ))}
  </dl>
);

const NAV = 'grid h-10 w-10 cursor-pointer place-items-center rounded-lg text-black hover:bg-zinc-100 disabled:cursor-default disabled:text-zinc-300 disabled:hover:bg-transparent';

/** A month at a glance, and the same days in words below it. */
export const WorkAttendancePane: React.FC<{ ctrl: WorkSectionController }> = ({ ctrl }) => {
  const thisMonth = ctrl.todayKey.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const entries = ctrl.unified.attendanceHistoryEntries;
  const byDay = useMemo(() => new Map(entries.map((e) => [e.dateKey, e])), [entries]);
  const first = entries.length ? entries[entries.length - 1].dateKey.slice(0, 7) : thisMonth;
  const onLeave = (day: string) => ctrl.myLeaves.some((l) => l.status === 'approved' && l.start_date <= day && l.end_date >= day);
  const listed = entries.filter((e) => e.dateKey.startsWith(month));

  return (
    <div className="space-y-4">
      <div className="lg:hidden"><WorkStats ctrl={ctrl} /></div>

      <section className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <button type="button" aria-label="Previous month" disabled={month <= first} onClick={() => setMonth(shiftMonth(month, -1))} className={NAV}><ChevronLeft className="h-5 w-5" /></button>
          <h2 className="text-sm font-semibold text-black" aria-live="polite">{formatDay(`${month}-01`, { month: 'long', year: 'numeric' })}</h2>
          <button type="button" aria-label="Next month" disabled={month >= thisMonth} onClick={() => setMonth(shiftMonth(month, 1))} className={NAV}><ChevronRight className="h-5 w-5" /></button>
        </div>
        <div className="mt-3 grid grid-cols-7 text-center text-[12px] text-zinc-600" aria-hidden="true">
          {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i}>{d}</span>)}
        </div>
        <div className="mt-2 grid grid-cols-7 gap-y-1.5">
          {monthGrid(month).map((day, i) => {
            if (!day) return <span key={i} />;
            const entry = byDay.get(day);
            const leave = !entry && onLeave(day);
            const state = entry ? entry.statusLabel : leave ? 'Leave' : '';
            return (
              <span
                key={day}
                title={state || undefined}
                aria-label={`${formatDay(day)}${state ? `, ${state}` : ''}`}
                role="img"
                className={`mx-auto grid h-9 w-9 place-items-center rounded-full text-[13px] tabular-nums ${
                  entry ? 'bg-[#09090B] font-semibold text-white' : leave ? 'bg-amber-100 text-amber-900' : day > ctrl.todayKey ? 'text-zinc-400' : 'text-zinc-700'
                } ${day === ctrl.todayKey ? 'ring-2 ring-black ring-offset-2' : ''}`}
              >
                {Number(day.slice(8))}
              </span>
            );
          })}
        </div>
        <div className="mt-4 flex gap-5 text-[12px] text-zinc-600">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#09090B]" />Active</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-200" />Approved leave</span>
        </div>
      </section>

      {listed.length === 0 ? (
        <p className="py-4 text-center text-[13px] text-zinc-600">Nothing recorded in this month.</p>
      ) : (
        <ul className="divide-y divide-zinc-100 rounded-2xl border border-zinc-200 bg-white">
          {listed.map((entry) => (
            <li key={entry.dateKey} className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-black">{formatDay(entry.dateKey)}</p>
                <p className="mt-0.5 truncate text-[13px] text-zinc-600">{entry.detail}</p>
              </div>
              <span className="shrink-0 text-[13px] text-zinc-600">{entry.statusLabel}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
