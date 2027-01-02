import React, { useState } from 'react';
import { CANONICAL_DEPARTMENTS } from '../../../lib/workspaceDepartments';
import type { DepartmentId } from '../../../types/database';
import { BRANCHES, PLAIN_MEMBER_KEY } from '../people.constants';
import { countPlaces, groupPositions, holdersOf, moreHolders, specialAreas, topRows } from '../people.model';
import type { OrgBranch, OrgChart } from '../people.types';
import { AddToStructure } from './AddToStructure';
import { PositionRows, Row } from './PositionRows';

/** Every position of the company and who holds it, one side and one department at a time. */
export const StructurePane: React.FC<{ chart: OrgChart; onChanged: () => void }> = ({ chart, onChanged }) => {
  const [department, setDepartment] = useState<DepartmentId>('operations');
  const [branch, setBranch] = useState<OrgBranch>('male');
  const { places, filled } = countPlaces(chart, department);
  const pill = (on: boolean) => `h-9 shrink-0 cursor-pointer rounded-full border px-3.5 text-[13px] font-medium ${on ? 'border-black bg-black text-white' : 'border-zinc-300 bg-white text-zinc-700 hover:border-black'}`;
  return (
    <div className="space-y-8">
      <section aria-label="Board and CEO">
        <h2 className="mb-3 text-[15px] font-semibold text-black">Board and CEO</h2>
        <ul className="divide-y divide-zinc-100 rounded-2xl border border-zinc-200 bg-white">
          {topRows(chart).map((r) => <Row key={r.key} title={r.title} people={r.people} />)}
        </ul>
      </section>

      {specialAreas(chart.positions).map(({ area, name }) => <section key={area} aria-label={name}>
        <h2 className="text-[15px] font-semibold text-black">{name}</h2>
        <p className="mb-3 mt-0.5 text-[13px] text-zinc-600">Reports to the CEO. Only the Chairman, the CEOs and the team see this. Everyone else sees its people as Members.</p>
        <ul className="divide-y divide-zinc-100 rounded-2xl border border-zinc-200 bg-white">
          {groupPositions(chart.positions, area).flatMap((g) => g.positions).flatMap((p) =>
            BRANCHES.map((b) => <Row key={`${p.key}-${b.id}`} title={`${p.title}, ${b.label.toLowerCase()}`} people={holdersOf(chart, p.key, b.id)} more={moreHolders(chart, p.key, b.id)} />)
          )}
        </ul>
      </section>)}

      <section aria-label="Departments">
        <h2 className="mb-3 text-[15px] font-semibold text-black">Departments</h2>
        <div className="flex flex-wrap gap-2">
          {CANONICAL_DEPARTMENTS.map((d) => (
            <button key={d.id} type="button" aria-pressed={department === d.id} onClick={() => setDepartment(d.id)} className={pill(department === d.id)}>{d.label}</button>
          ))}
        </div>
        <div className="mt-4 flex gap-2">
          {BRANCHES.map((b) => (
            <button key={b.id} type="button" aria-pressed={branch === b.id} onClick={() => setBranch(b.id)} className={pill(branch === b.id)}>{b.label}</button>
          ))}
        </div>
        {places > 0 && <p className="mt-4 text-[13px] text-zinc-600">{filled} of {places} places filled, both sides together</p>}
        <div className="mt-2 rounded-2xl border border-zinc-200 bg-white">
          {groupPositions(chart.positions, department).map((g) => (
            <div key={g.team ?? 'main'} className="border-t border-zinc-100 first:border-t-0">
              {g.team && <h3 className="px-4 pt-3.5 text-[13px] font-semibold text-black sm:px-5">{g.team}</h3>}
              <ul>{g.positions.map((p) => <PositionRows key={p.key} chart={chart} position={p} branch={branch} />)}</ul>
            </div>
          ))}
          {chart.can_manage && <AddToStructure key={department} chart={chart} department={department} onAdded={onChanged} />}
        </div>
      </section>

      <section aria-label="Members">
        <h2 className="mb-3 text-[15px] font-semibold text-black">Members, no department yet</h2>
        <ul className="divide-y divide-zinc-100 rounded-2xl border border-zinc-200 bg-white">
          {BRANCHES.map((b) => <Row key={b.id} title={b.label} people={holdersOf(chart, PLAIN_MEMBER_KEY, b.id)} more={moreHolders(chart, PLAIN_MEMBER_KEY, b.id)} empty="Nobody" />)}
        </ul>
      </section>
    </div>
  );
};
