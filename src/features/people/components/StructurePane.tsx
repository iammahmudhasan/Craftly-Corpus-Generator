import React, { useState } from 'react';
import { UserAvatar } from '../../../components/UserAvatar';
import { CANONICAL_DEPARTMENTS } from '../../../lib/workspaceDepartments';
import type { DepartmentId } from '../../../types/database';
import { BRANCHES, PLAIN_MEMBER_KEY } from '../people.constants';
import { useAction } from '../people.controller';
import { groupPositions, holdersOf, moreHolders, specialAreas, topRows } from '../people.model';
import { addOrgPosition } from '../people.service';
import type { OrgBranch, OrgChart, OrgPerson } from '../people.types';

const Holders: React.FC<{ people: OrgPerson[]; empty?: string; more?: number }> = ({ people, empty = 'Open', more = 0 }) =>
  people.length === 0 ? (
    <span className="text-[13px] text-zinc-500">{empty}</span>
  ) : (
    <span className="flex flex-col gap-1.5">
      {people.map((p) => (
        <span key={p.id} className="flex min-w-0 items-center gap-2">
          <UserAvatar name={p.name} avatarUrl={p.avatar_url} size="xs" />
          <span className="min-w-0 break-words text-[13px] font-medium text-black">{p.name}{p.intern && <span className="font-normal text-zinc-600">, intern</span>}</span>
        </span>
      ))}
      {more > 0 && <span className="text-[13px] text-zinc-600">and {more} more</span>}
    </span>
  );

const Row: React.FC<{ title: string; people: OrgPerson[]; empty?: string; more?: number }> = ({ title, people, empty, more }) => (
  <li className="grid grid-cols-2 items-start gap-4 px-4 py-2.5 sm:px-5">
    <span className="text-[13px] text-zinc-700">{title}</span>
    <Holders people={people} empty={empty} more={more} />
  </li>
);

const AddPosition: React.FC<{ department: DepartmentId; onAdded: () => void }> = ({ department, onAdded }) => {
  const [title, setTitle] = useState('');
  const action = useAction();
  return (
    <form
      className="flex flex-wrap gap-2 border-t border-zinc-100 px-4 py-3 sm:px-5"
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(() => addOrgPosition(department, title, null)).then((done) => {
          if (!done) return;
          setTitle('');
          onAdded();
        });
      }}
    >
      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="New position" aria-label="New position" className="h-10 min-w-0 flex-1 rounded-xl border border-zinc-300 px-3.5 text-[13px] text-black placeholder:text-zinc-500 focus:border-black focus:outline-none" />
      <button type="submit" disabled={action.busy || title.trim().length < 3} className="h-10 cursor-pointer rounded-xl border border-zinc-300 px-4 text-[13px] font-medium text-black hover:border-black disabled:cursor-default disabled:opacity-40">Add</button>
      {action.error && <p role="alert" className="w-full text-[13px] text-red-600">{action.error}</p>}
    </form>
  );
};

/** Every position of the company and who holds it, one side and one department at a time. */
export const StructurePane: React.FC<{ chart: OrgChart; onChanged: () => void }> = ({ chart, onChanged }) => {
  const [department, setDepartment] = useState<DepartmentId>('operations');
  const [branch, setBranch] = useState<OrgBranch>('male');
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
        <div className="mt-4 rounded-2xl border border-zinc-200 bg-white">
          {groupPositions(chart.positions, department).map((g) => (
            <div key={g.team ?? 'main'} className="border-t border-zinc-100 first:border-t-0">
              {g.team && <h3 className="px-4 pt-3.5 text-[13px] font-semibold text-black sm:px-5">{g.team}</h3>}
              <ul>{g.positions.map((p) => <Row key={p.key} title={p.title} people={holdersOf(chart, p.key, branch)} more={moreHolders(chart, p.key, branch)} />)}</ul>
            </div>
          ))}
          {chart.can_manage && <AddPosition department={department} onAdded={onChanged} />}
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
