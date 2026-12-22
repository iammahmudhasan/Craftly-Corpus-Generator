import React from 'react';
import { ChevronRight, UserPlus } from 'lucide-react';
import { Banner, SMALL_DARK, SMALL_LIGHT } from '../../../components/formControls';
import { UserAvatar } from '../../../components/UserAvatar';
import { useAction } from '../../people';
import { unitLabel } from '../departments.model';
import { declineRequest } from '../departments.service';
import type { DepartmentOverview, JoinRequest, UnitKey } from '../departments.types';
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
  const action = useAction();
  const people = overview.units.reduce((sum, u) => sum + u.members, 0);
  const unplaced = overview.unplaced ?? 0;
  const asked = (key: UnitKey) => overview.requests.filter((r) => r.to_department === key).length;

  return (
    <>
      <header>
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-black sm:text-[30px]">Departments</h1>
        <p className="mt-1 text-sm text-zinc-600">{people} {people === 1 ? 'person has' : 'people have'} a place</p>
      </header>
      {action.error && <div className="mt-4"><Banner banner={{ kind: 'err', text: action.error }} /></div>}

      {overview.requests.length > 0 && (
        <section aria-label="Requests to join" className="mt-6">
          <h2 className="text-sm font-semibold text-black">Want to join</h2>
          <ul className="mt-3 grid gap-3 md:grid-cols-2">
            {overview.requests.map((r) => (
              <li key={r.id} className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
                <div className="flex items-center gap-3">
                  <UserAvatar name={r.name} avatarUrl={r.avatar_url} size="md" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-black">{r.name}</p>
                    <p className="text-[13px] text-zinc-600">{r.as_intern ? `Internship in ${unitLabel(r.to_department)}, next to the own position` : `${r.from_department ? `${unitLabel(r.from_department)} to ` : ''}${unitLabel(r.to_department)}`}</p>
                  </div>
                </div>
                {r.reason && <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-black">{r.reason}</p>}
                {!r.signed && <p className="mt-3 text-[13px] text-amber-800">Has not signed the Code of Conduct yet, so a position has to wait.</p>}
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" disabled={!r.signed} onClick={() => onPlace(r)} className={SMALL_DARK}>Give a position</button>
                  <button type="button" disabled={action.busy} onClick={() => void action.run(() => declineRequest(r.id)).then(onChanged)} className={SMALL_LIGHT}>Decline</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {unplaced > 0 && (
        <button type="button" onClick={onAdd} className="mt-6 flex w-full cursor-pointer items-center gap-4 rounded-2xl bg-[#09090B] px-4 py-4 text-left text-white hover:bg-zinc-800 sm:px-5">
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
