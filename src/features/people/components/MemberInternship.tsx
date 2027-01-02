import React, { useState } from 'react';
import { unitLabel } from '../../../lib/workspaceDepartments';
import { sidePositions, workAreasOf, workAreaTitle } from '../people.model';
import { setMemberInternship } from '../people.service';
import type { MemberRow, OrgChart, OrgPosition, PositionArea } from '../people.types';
import { WorkAreaSelect } from './WorkAreaSelect';

const SELECT = 'h-11 w-full rounded-xl border border-zinc-300 bg-white px-3.5 text-[14px] text-black focus:border-black focus:outline-none';

interface MemberInternshipProps {
  member: MemberRow;
  chart: OrgChart;
  own: OrgPosition;
  startArea?: PositionArea;
  busy: boolean;
  apply: (work: () => Promise<unknown>) => void;
}

/** Somebody permanent who also learns another job, as an intern (docs/decisions/0034). */
export const MemberInternship: React.FC<MemberInternshipProps> = ({ member, chart, own, startArea, busy, apply }) => {
  const side = chart.positions.find((p) => p.key === member.side_position_key) ?? null;
  const [open, setOpen] = useState(startArea !== undefined);
  const [key, setKey] = useState('');
  const [workArea, setWorkArea] = useState<string | null>(null);
  // The present internship stays on the list only to change its area of work.
  const options = sidePositions(chart, own).filter((p) => p.key !== side?.key || workAreasOf(chart, p.key).length > 0);
  const sideWork = workAreaTitle(chart, member.side_area_key);
  const pick = (next: string) => { setKey(next); setWorkArea(null); };
  const departments = [...new Set(options.map((p) => p.department))].filter((d) => d !== null);
  const [department, setDepartment] = useState<string>(startArea ?? '');

  if (!open) {
    return (
      <>
        <p className="text-[13px] leading-relaxed text-zinc-700">{side ? `Intern ${side.title}${sideWork ? ` · ${sideWork}` : ''}, next to ${own.title}.` : `They keep ${own.title} and also work as an intern in another position.`}</p>
        <div className={`mt-3 grid gap-2 ${side ? 'grid-cols-2' : ''}`}>
          <button type="button" onClick={() => setOpen(true)} className="h-11 cursor-pointer rounded-xl border border-zinc-300 text-[14px] font-medium text-black hover:border-black">{side ? 'Change' : 'Add an internship'}</button>
          {side && <button type="button" disabled={busy} onClick={() => apply(() => setMemberInternship(member.id, null))} className="h-11 cursor-pointer rounded-xl border border-zinc-300 text-[14px] font-medium text-black hover:border-black disabled:opacity-50">End internship</button>}
        </div>
      </>
    );
  }
  return (
    <div className="space-y-3">
      <select aria-label="Department of the internship" value={department} onChange={(e) => { setDepartment(e.target.value); pick(''); }} className={SELECT}>
        <option value="">Choose a department</option>
        {departments.map((d) => <option key={d} value={d}>{unitLabel(d)}</option>)}
      </select>
      {department && (
        <select aria-label="Internship" value={key} onChange={(e) => pick(e.target.value)} className={SELECT}>
          <option value="">Choose a position</option>
          {options.filter((p) => p.department === department).map((p) => <option key={p.key} value={p.key}>Intern {p.title}</option>)}
        </select>
      )}
      <WorkAreaSelect chart={chart} positionKey={key || null} value={workArea} onChange={setWorkArea} />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setOpen(false)} className="h-11 cursor-pointer rounded-xl border border-zinc-300 text-[14px] font-medium text-black hover:border-black">Cancel</button>
        <button type="button" disabled={busy || !key || (!workArea && workAreasOf(chart, key).length > 0)} onClick={() => apply(() => setMemberInternship(member.id, key, workArea))} className="h-11 cursor-pointer rounded-xl bg-black text-[14px] font-semibold text-white hover:bg-zinc-800 disabled:cursor-default disabled:bg-zinc-200 disabled:text-zinc-500">Save</button>
      </div>
    </div>
  );
};
