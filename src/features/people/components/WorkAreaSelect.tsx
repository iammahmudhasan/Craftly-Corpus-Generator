import React from 'react';
import { workAreasOf } from '../people.model';
import type { OrgChart } from '../people.types';

interface WorkAreaSelectProps {
  chart: OrgChart;
  positionKey: string | null;
  value: string | null;
  onChange: (key: string | null) => void;
}

/** Which work of a position somebody does; nothing where a position has only one (docs/decisions/0088). */
export const WorkAreaSelect: React.FC<WorkAreaSelectProps> = ({ chart, positionKey, value, onChange }) => {
  const areas = workAreasOf(chart, positionKey);
  if (areas.length === 0) return null;
  const held = (key: string) => chart.people.filter((p) => p.area_key === key).length;
  return (
    <select
      aria-label="Area of work"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
      className="h-11 w-full rounded-xl border border-zinc-300 bg-white px-3.5 text-[14px] text-black focus:border-black focus:outline-none"
    >
      <option value="">Choose the area of work</option>
      {areas.map((a) => {
        const n = held(a.key);
        return <option key={a.key} value={a.key}>{a.title} ({n === 0 ? 'open' : n === 1 ? '1 person' : `${n} people`})</option>;
      })}
    </select>
  );
};
