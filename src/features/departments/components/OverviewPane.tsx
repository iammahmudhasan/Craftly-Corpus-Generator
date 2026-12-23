import React from 'react';
import { ChevronRight, UserPlus } from 'lucide-react';
import { SMALL_LIGHT } from '../../../components/formControls';
import { unitLabel } from '../departments.model';
import type { DepartmentOverview, JoinRequest, UnitKey } from '../departments.types';
import { JoinRequests } from './JoinRequests';
import { Leads, UnitIcon } from './unitUi';

interface OverviewPaneProps {
  overview: DepartmentOverview;
  onOpen: (unit: UnitKey) => void;
  onPlace: (request: JoinRequest) => void;
  onAdd: () => void;
  onOpenPeople: () => void;
  onChanged: () => void;
}

/** Everything at a glance for the CEOs: who wants in, who has no place yet, and each department. */
export const OverviewPane: React.FC<OverviewPaneProps> = ({ overview, onOpen, onPlace, onAdd, onOpenPeople, onChanged }) => {
  const people = overview.units.reduce((sum, u) => sum + u.members, 0);
  const unplaced = overview.unplaced ?? 0;
  const asked = (key: UnitKey) => overview.requests.filter((r) => r.to_department === key).length;

  return (
    <>
      <header>
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-black sm:text-[30px]">Departments</h1>
        <p className="mt-1 text-sm text-zinc-600">{people} {people === 1 ? 'person has' : 'people have'} a place</p>
      </header>

      <JoinRequests requests={overview.requests} showDecider onPlace={onPlace} onChanged={onChanged} />

      {unplaced > 0 && (
        <button type="button" onClick={onAdd} className="mt-6 flex w-full cursor-pointer items-center gap-4 rounded-2xl bg-ink px-4 py-4 text-left text-white hover:bg-zinc-800 sm:px-5">
          <UserPlus className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{unplaced} {unplaced === 1 ? 'person has' : 'people have'} no position yet</span>
            <span className="mt-0.5 block text-[13px] text-zinc-300">Choose somebody and give them a place</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-zinc-300" aria-hidden="true" />
        </button>
      )}

      <ul className="mt-6 grid gap-3 md:grid-cols-2">
        {overview.units.map((u) => (
          <li key={u.key}>
            <button type="button" onClick={() => onOpen(u.key)} className="flex h-full w-full cursor-pointer items-start gap-4 rounded-2xl border border-zinc-200 bg-white p-4 text-left transition-colors hover:border-black sm:p-5">
              <UnitIcon unit={u.key} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-[15px] font-semibold leading-snug text-black">{unitLabel(u.key)}</span>
                  <span className="shrink-0 text-[13px] tabular-nums text-zinc-600">{u.members} {u.members === 1 ? 'person' : 'people'}</span>
                </span>
                <span className="mt-2 block"><Leads leads={u.leads} /></span>
                {u.stats && (u.members > 0 || asked(u.key) > 0) && (
                  <span className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] tabular-nums text-zinc-600">
                    <span>{u.stats.present} here today</span>
                    {u.stats.waiting > 0 && <span className="font-medium text-black">{u.stats.waiting} to review</span>}
                    {u.stats.blockers > 0 && <span className="font-medium text-red-700">{u.stats.blockers} blocked</span>}
                    {asked(u.key) > 0 && <span className="font-medium text-black">{asked(u.key)} asked to join</span>}
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onOpenPeople} className={`${SMALL_LIGHT} mt-6`}>Open the people database</button>
    </>
  );
};
