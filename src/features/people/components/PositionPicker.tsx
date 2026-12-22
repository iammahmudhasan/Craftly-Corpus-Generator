import React from 'react';
import { CANONICAL_DEPARTMENTS } from '../../../lib/workspaceDepartments';
import { BRANCHES, PLAIN_MEMBER_KEY } from '../people.constants';
import { groupPositions, needsBranch } from '../people.model';
import type { OrgChart, PositionArea, PositionChoice } from '../people.types';

const selectClass = 'h-11 w-full rounded-xl border border-zinc-300 bg-white px-3.5 text-[14px] text-black focus:border-black focus:outline-none';

interface PositionPickerProps {
  chart: OrgChart;
  area: PositionArea;
  onAreaChange: (area: PositionArea) => void;
  choice: PositionChoice;
  onChange: (choice: PositionChoice) => void;
}

/** Department (or plain member), then position, then side; a CEO can also be interim. */
export const PositionPicker: React.FC<PositionPickerProps> = ({ chart, area, onAreaChange, choice, onChange }) => {
  const position = chart.positions.find((p) => p.key === choice.positionKey) ?? null;
  const pick = (key: string) => {
    const next = chart.positions.find((p) => p.key === key) ?? null;
    onChange({ positionKey: next?.key ?? null, branch: needsBranch(next) ? choice.branch : null, interim: next?.level === 'ceo' && choice.interim });
  };
  return (
    <div className="space-y-3">
      <select
        aria-label="Department"
        value={area}
        onChange={(e) => {
          const next = e.target.value as PositionArea;
          onAreaChange(next);
          onChange({ positionKey: next === 'member' ? PLAIN_MEMBER_KEY : null, branch: choice.branch, interim: false });
        }}
        className={selectClass}
      >
        <option value="member">Member, no department yet</option>
        <option value="top">Board and CEO</option>
        {CANONICAL_DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
      </select>
      {area !== 'member' && <select aria-label="Position" value={choice.positionKey ?? ''} onChange={(e) => pick(e.target.value)} className={selectClass}>
        <option value="">Choose a position</option>
        {groupPositions(chart.positions, area).map((g) =>
          g.team ? (
            <optgroup key={g.team} label={g.team}>
              {g.positions.map((p) => <option key={p.key} value={p.key}>{p.title}</option>)}
            </optgroup>
          ) : (
            g.positions.map((p) => <option key={p.key} value={p.key}>{p.title}</option>)
          )
        )}
      </select>}
      {needsBranch(position) && (
        <div role="radiogroup" aria-label="Side" className="grid grid-cols-2 gap-2">
          {BRANCHES.map((b) => (
            <button
              key={b.id}
              type="button"
              role="radio"
              aria-checked={choice.branch === b.id}
              onClick={() => onChange({ ...choice, branch: b.id })}
              className={`h-11 cursor-pointer rounded-xl border text-[14px] font-medium ${choice.branch === b.id ? 'border-black bg-black text-white' : 'border-zinc-300 bg-white text-black hover:border-black'}`}
            >
              {b.label}
            </button>
          ))}
        </div>
      )}
      {position?.level === 'ceo' && (
        <label className="flex cursor-pointer items-center gap-2.5 text-[14px] text-black">
          <input type="checkbox" checked={choice.interim} onChange={(e) => onChange({ ...choice, interim: e.target.checked })} className="h-4 w-4 accent-black" />
          Interim CEO
        </label>
      )}
    </div>
  );
};
