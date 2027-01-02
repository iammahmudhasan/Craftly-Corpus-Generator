import React from 'react';
import { unitLabel } from '../../../../lib/workspaceDepartments';
import type { WorkspaceToday } from '../../today.model';
import { formatDay } from '../../workSection.model';

export const HomeHeading: React.FC<{ title: string; note?: string }> = ({ title, note }) => (
  <div className="mb-3.5 flex items-baseline justify-between gap-3">
    <h2 className="text-base font-bold tracking-tight text-black">{title}</h2>
    {note && <span className="shrink-0 text-[13px] text-zinc-600">{note}</span>}
  </div>
);

/** Stands where something is about to appear, in its size, so that the page does not jump. */
export const Coming: React.FC<{ className: string }> = ({ className }) => <span aria-hidden="true" className={`block animate-pulse rounded-lg bg-zinc-100 motion-reduce:animate-none ${className}`} />;

/** `coming` is false when the numbers could not be loaded: then a dash says that there is none. */
export const TodayNumbers: React.FC<{ today: WorkspaceToday | null; waiting: number | null; leads: boolean; coming: boolean }> = ({ today, waiting, leads, coming }) => (
  <dl className="grid grid-cols-3 gap-3 border-y border-zinc-200 py-[18px]">
    {(
      [
        [leads ? 'people you lead' : 'people', today?.people],
        // Who leads people is not one of them: the own day stands in the line above, and in the calendar.
        [leads ? 'of them here today' : 'here today', today?.present],
        ['waiting for you', waiting],
      ] as const
    ).map(([label, value]) => (
      <div key={label} className="flex min-w-0 flex-col-reverse justify-end">
        <dt className="mt-0.5 text-[13px] leading-snug text-zinc-600">{label}</dt>
        <dd className="text-[26px] font-bold leading-tight tracking-tight tabular-nums text-black">{value != null ? value.toLocaleString('en-US') : coming ? <Coming className="my-[5px] h-[23px] w-12" /> : <span className="text-zinc-500">–</span>}</dd>
      </div>
    ))}
  </dl>
);

const BAR_HEIGHT = 118;

export const UploadsChart: React.FC<{ days: { day: string; count: number }[] | undefined }> = ({ days }) => {
  if (!days?.length) {
    return (
      <section>
        <HomeHeading title="Corpus files uploaded" />
        <Coming className="h-[170px]" />
      </section>
    );
  }
  const most = Math.max(1, ...days.map((d) => d.count));
  const from = days[0].day;
  const to = days[days.length - 1].day;
  const range = `${from.slice(0, 7) === to.slice(0, 7) ? Number(from.slice(8)) : formatDay(from, { day: 'numeric', month: 'short' })} to ${formatDay(to, { day: 'numeric', month: 'short' })}`;
  return (
    <section>
      <HomeHeading title="Corpus files uploaded" note={range} />
      <ol className="grid grid-flow-col auto-cols-fr items-end gap-1.5 pt-1 sm:gap-2.5">
        {days.map(({ day, count }) => {
          const isToday = day === to;
          return (
            <li key={day} aria-label={`${formatDay(day)}: ${count} files`} className={`flex min-w-0 flex-col items-center gap-1.5 text-[11px] tabular-nums ${isToday ? 'font-bold text-black' : 'font-medium text-zinc-600'}`}>
              <span className={count === most ? 'font-bold text-black' : undefined}>{count.toLocaleString('en-US')}</span>
              <span className={`w-full rounded-b-sm rounded-t-md ${isToday ? 'bg-ink' : 'bg-zinc-300'}`} style={{ height: Math.max(3, Math.round((count / most) * BAR_HEIGHT)) }} />
              <span>{Number(day.slice(8))}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
};

export const UnitsToday: React.FC<{ units: { key: string; members: number; present: number }[] | undefined }> = ({ units }) => (
  <section>
    <HomeHeading title="Units today" />
    <ul className="space-y-3.5">
      {!units && [0, 1, 2, 3, 4].map((i) => <li key={i}><Coming className="h-[34px]" /></li>)}
      {units?.map((u) => (
        <li key={u.key}>
          <div className="flex justify-between gap-3 text-[13px] font-medium text-black">
            <span>{unitLabel(u.key)}</span>
            <span className="tabular-nums text-zinc-600">{u.members === 0 ? 'Nobody yet' : `${u.present} of ${u.members}`}</span>
          </div>
          {/* One piece per person while they can be told apart, then a plain bar. */}
          {u.members > 0 && u.members <= 24 ? (
            <div className="mt-1.5 flex gap-[3px]" aria-hidden="true">
              {Array.from({ length: u.members }, (_, i) => <span key={i} className={`h-2 flex-1 rounded-[2px] ${i < u.present ? 'bg-ink' : 'bg-zinc-200'}`} />)}
            </div>
          ) : (
            <div className="mt-1.5 h-2 overflow-hidden rounded-[2px] bg-zinc-200" aria-hidden="true"><div className="h-full bg-ink" style={{ width: `${(u.present / Math.max(1, u.members)) * 100}%` }} /></div>
          )}
        </li>
      ))}
    </ul>
  </section>
);
