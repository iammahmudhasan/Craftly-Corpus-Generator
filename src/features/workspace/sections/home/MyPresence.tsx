import React from 'react';
import { Check } from 'lucide-react';
import { presence, smoothLine } from '../../today.model';
import { formatDay } from '../../workSection.model';

const W = 600;
const H = 160;

/** A member's own attendance: how many days they came, and how regularly as a line. */
export const MyPresence: React.FC<{ markedDays: string[]; todayKey: string }> = ({ markedDays, todayKey }) => {
  const { total, percent, days } = presence(markedDays, todayKey);
  const line = smoothLine(days.map((d) => d.percent), W, H);
  const last = days[days.length - 1].day;
  return (
    <section aria-label="Your attendance">
      <p className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white px-4 py-3.5 sm:px-5">
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-black">Days present</span>
          {last === todayKey && <span className="mt-0.5 flex items-center gap-1 text-[13px] text-zinc-600"><Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />Marked today</span>}
        </span>
        <span className="text-[26px] font-bold leading-none tracking-tight tabular-nums text-black">{total.toLocaleString('en-US')}</span>
      </p>
      <div className="mt-3 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
        <p className="flex items-baseline gap-2">
          <span className="text-[40px] font-bold leading-none tracking-tight tabular-nums text-black">{percent}%</span>
          <span className="text-[13px] text-zinc-600">of the last 7 days, without Friday</span>
        </p>
        <div className="mt-5 grid grid-cols-[1fr_auto] gap-x-3">
          <div className="relative h-36 sm:h-56 lg:h-80">
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" role="img" aria-label={`${percent}% now, ${days[0].percent}% on ${formatDay(days[0].day)}`}>
              {[0, H / 2, H].map((y) => <line key={y} x1="0" x2={W} y1={y} y2={y} stroke="var(--color-zinc-200)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
              <path d={`${line}L${W} ${H}L0 ${H}Z`} fill="var(--color-ink)" fillOpacity="0.06" />
              <path d={line} fill="none" stroke="var(--color-ink)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </svg>
            <span className="absolute right-0 h-3 w-3 -translate-y-1/2 translate-x-1/2 rounded-full border-2 border-white bg-ink" style={{ top: `${100 - percent}%` }} aria-hidden="true" />
          </div>
          <div className="flex flex-col justify-between text-right text-[11px] leading-none tabular-nums text-zinc-600" aria-hidden="true">
            {['100%', '50%', '0%'].map((l) => <span key={l} className="-my-[5px]">{l}</span>)}
          </div>
          <div className="mt-3 flex justify-between text-[12px] text-zinc-600">
            <span>{formatDay(days[0].day, { day: 'numeric', month: 'short' })}</span>
            <span>{last === todayKey ? 'Today' : 'Yesterday'}</span>
          </div>
        </div>
      </div>
    </section>
  );
};
