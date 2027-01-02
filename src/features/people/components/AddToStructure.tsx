import React, { useState } from 'react';
import type { DepartmentId } from '../../../types/database';
import { useAction } from '../people.controller';
import { canIntern } from '../people.model';
import { addOrgPosition, addWorkArea } from '../people.service';
import type { OrgChart } from '../people.types';

/** The company grows by adding: a position in the department, or an area of work in one of its positions. */
export const AddToStructure: React.FC<{ chart: OrgChart; department: DepartmentId; onAdded: () => void }> = ({ chart, department, onAdded }) => {
  const [into, setInto] = useState('');
  const [title, setTitle] = useState('');
  const action = useAction();
  const positions = chart.positions.filter((p) => p.department === department && !p.unit && canIntern(p));
  return (
    <form
      className="flex flex-wrap gap-2 border-t border-zinc-100 px-4 py-3 sm:px-5"
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(() => (into ? addWorkArea(into, title) : addOrgPosition(department, title, null))).then((done) => {
          if (!done) return;
          setTitle('');
          onAdded();
        });
      }}
    >
      <select aria-label="What to add" value={into} onChange={(e) => setInto(e.target.value)} className="h-10 w-full min-w-0 rounded-xl border border-zinc-300 bg-white px-3 text-[13px] text-black focus:border-black focus:outline-none sm:w-56">
        <option value="">A new position</option>
        {positions.map((p) => <option key={p.key} value={p.key}>New work in {p.title}</option>)}
      </select>
      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder={into ? 'Name of the work' : 'Name of the position'} aria-label="Name" className="h-10 min-w-0 flex-1 rounded-xl border border-zinc-300 px-3.5 text-[13px] text-black placeholder:text-zinc-500 focus:border-black focus:outline-none" />
      <button type="submit" disabled={action.busy || title.trim().length < 3} className="h-10 cursor-pointer rounded-xl border border-zinc-300 px-4 text-[13px] font-medium text-black hover:border-black disabled:cursor-default disabled:opacity-40">Add</button>
      {action.error && <p role="alert" className="w-full text-[13px] text-red-600">{action.error}</p>}
    </form>
  );
};
