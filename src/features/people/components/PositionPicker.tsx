import React from 'react';
import { CANONICAL_DEPARTMENTS } from '../../../lib/workspaceDepartments';
import { BRANCHES, PLAIN_MEMBER_KEY } from '../people.constants';
import { canIntern, groupPositions, needsBranch, specialAreas } from '../people.model';
import type { OrgChart, PositionArea, PositionChoice } from '../people.types';
import { WorkAreaSelect } from './WorkAreaSelect';

const selectClass = 'h-11 w-full rounded-xl border border-zinc-300 bg-white px-3.5 text-[14px] text-black focus:border-black focus:outline-none';

/** Interim CEO is a seat of the CEO position, offered as a choice of its own. */
const INTERIM = ':interim';

const TERMS = [
  { intern: true, label: 'Intern', text: 'See how they work first' },
  { intern: false, label: 'Permanent', text: 'The full position' },
] as const;

interface PositionPickerProps {
  chart: OrgChart;
  area: PositionArea;
  /** Left out for a chief or head: the department stays, and only its working positions are offered. */
  onAreaChange?: (area: PositionArea) => void;
  choice: PositionChoice;
  onChange: (choice: PositionChoice) => void;
  /** Already settled, so not asked: the side, or that it is an internship. */
  sideKnown?: boolean;
  asIntern?: boolean;
}

/** Department (or plain member), then position, area of work, side, and intern or permanent. */
export const PositionPicker: React.FC<PositionPickerProps> = ({ chart, area, onAreaChange, choice, onChange, sideKnown = false, asIntern = false }) => {
  const position = chart.positions.find((p) => p.key === choice.positionKey) ?? null;
  const offered = onAreaChange ? chart.positions : chart.positions.filter((p) => p.level === 'staff' && (!asIntern || canIntern(p)));
  const pick = (value: string) => {
    const interim = value.endsWith(INTERIM);
    const key = interim ? value.slice(0, -INTERIM.length) : value;
    const next = chart.positions.find((p) => p.key === key) ?? null;
    onChange({ positionKey: next?.key ?? null, branch: needsBranch(next) ? choice.branch : null, interim, intern: canIntern(next) ? choice.intern : null, workArea: null });
  };
  return (
    <div className="space-y-3">
      {onAreaChange && <select
        aria-label="Department"
        value={area}
        onChange={(e) => {
          const next = e.target.value as PositionArea;
          onAreaChange(next);
          onChange({ positionKey: next === 'member' ? PLAIN_MEMBER_KEY : null, branch: choice.branch, interim: false, intern: choice.intern, workArea: null });
        }}
        className={selectClass}
      >
        <option value="member">Member, no department yet</option>
        <option value="top">Board and CEO</option>
        {specialAreas(chart.positions).map((s) => <option key={s.area} value={s.area}>{s.name}</option>)}
        {CANONICAL_DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
      </select>}
      {area !== 'member' && <select aria-label="Position" value={`${choice.positionKey ?? ''}${choice.interim ? INTERIM : ''}`} onChange={(e) => pick(e.target.value)} className={selectClass}>
        <option value="">Choose a position</option>
        {groupPositions(offered, area).map((g) =>
          g.team ? (
            <optgroup key={g.team} label={g.team}>
              {g.positions.map((p) => <option key={p.key} value={p.key}>{p.title}</option>)}
            </optgroup>
          ) : (
            g.positions.map((p) => (
              <React.Fragment key={p.key}>
                <option value={p.key}>{p.title}</option>
                {p.level === 'ceo' && <option value={p.key + INTERIM}>Interim CEO</option>}
              </React.Fragment>
            ))
          )
        )}
      </select>}
      <WorkAreaSelect chart={chart} positionKey={choice.positionKey} value={choice.workArea} onChange={(workArea) => onChange({ ...choice, workArea })} />
      {needsBranch(position) && !sideKnown && (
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
      {canIntern(position) && !asIntern && (
        <div role="radiogroup" aria-label="Intern or permanent" className="grid grid-cols-2 gap-2">
          {TERMS.map((t) => (
            <button
              key={t.label}
              type="button"
              role="radio"
              aria-checked={choice.intern === t.intern}
              onClick={() => onChange({ ...choice, intern: t.intern })}
              className={`min-h-[60px] cursor-pointer rounded-xl border px-3.5 py-2.5 text-left ${choice.intern === t.intern ? 'border-black bg-black text-white' : 'border-zinc-300 bg-white text-black hover:border-black'}`}
            >
              <span className="block text-[14px] font-medium">{t.label}</span>
              <span className={`block text-[12px] ${choice.intern === t.intern ? 'text-zinc-300' : 'text-zinc-600'}`}>{t.text}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
