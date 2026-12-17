import React, { useState } from 'react';
import { DefectTrendsSection } from './DefectTrendsSection';
import { ExemplarAdminSection } from './ExemplarAdminSection';

const WEEK_OPTIONS = [4, 12, 26] as const;

/** Improve data where it is written: see which defects are rising, and feature good examples. */
export const CoachingPanel: React.FC<{ refreshKey: number }> = ({ refreshKey }) => {
  const [weeks, setWeeks] = useState<number>(12);
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold text-black">Defect trends</h2>
          <div className="inline-flex rounded-lg bg-zinc-100 p-0.5">
            {WEEK_OPTIONS.map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={weeks === w}
                onClick={() => setWeeks(w)}
                className={`h-7 rounded-md px-2.5 text-[12px] font-semibold cursor-pointer ${weeks === w ? 'bg-white text-black shadow-xs' : 'text-zinc-500'}`}
              >
                {w} weeks
              </button>
            ))}
          </div>
        </div>
        <DefectTrendsSection weeks={weeks} refreshKey={refreshKey} />
      </div>
      <div className="space-y-3">
        <h2 className="text-[15px] font-bold text-black">Exemplar library</h2>
        <ExemplarAdminSection refreshKey={refreshKey} />
      </div>
    </div>
  );
};
