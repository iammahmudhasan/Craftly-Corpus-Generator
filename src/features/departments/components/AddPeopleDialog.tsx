import React, { useEffect, useRef } from 'react';
import { ChevronRight } from 'lucide-react';
import { FIELD } from '../../../components/formControls';
import { UserAvatar } from '../../../components/UserAvatar';
import { usePeople, type MemberRow, type PositionArea } from '../../people';
import { unitLabel } from '../departments.model';
import type { UnitKey } from '../departments.types';
import { Sheet, SheetClose } from './MemberSheet';

interface AddPeopleDialogProps {
  /** Where they will be placed; the CEO still chooses the position. */
  area?: PositionArea;
  /** Goes up after somebody was placed. */
  version: number;
  onPick: (member: MemberRow) => void;
  /** Left out while a record is open on top, so Escape closes only that one. */
  onClose?: () => void;
}

/** Everybody without a department. A search also finds people who already have one, to move them. */
export const AddPeopleDialog: React.FC<AddPeopleDialogProps> = ({ area, version, onPick, onClose }) => {
  const list = usePeople(true, 'waiting');
  const { search, setFilter, reload } = list;
  const lastVersion = useRef(version);
  useEffect(() => setFilter(search.trim() ? 'all' : 'waiting'), [search, setFilter]);
  useEffect(() => {
    if (lastVersion.current === version) return;
    lastVersion.current = version;
    void reload();
  }, [version, reload]);
  const rows = list.page?.rows ?? [];

  return (
    <Sheet label="Add people" onClose={onClose}>
      <header className="flex items-start justify-between gap-3 px-5 pt-5">
        <div>
          <h2 className="text-[17px] font-bold text-black">{area ? `Add people to ${unitLabel(area as UnitKey)}` : 'Give somebody a place'}</h2>
          <p className="mt-0.5 text-[13px] text-zinc-600">{search ? 'Everyone at Craftly' : 'People without a position'}</p>
        </div>
        <SheetClose onClose={onClose} />
      </header>
      <div className="px-5 py-4">
        <input type="search" value={search} onChange={(e) => list.setSearch(e.target.value)} placeholder="Search everyone" aria-label="Search everyone" className={`${FIELD} h-12`} />
      </div>
      <div className="min-h-[240px] flex-1 overflow-y-auto overscroll-contain border-t border-zinc-100">
        {list.error && <p role="alert" className="px-5 py-4 text-[13px] text-red-700">{list.error}</p>}
        {!list.page && list.loading && <p className="px-5 py-4 text-[13px] text-zinc-600">Loading…</p>}
        {list.page && rows.length === 0 && <p className="px-5 py-8 text-center text-[13px] text-zinc-600">{search ? 'Nobody matches.' : 'Everyone has a position.'}</p>}
        <ul className="divide-y divide-zinc-100">
          {rows.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => onPick(m)} className="flex w-full cursor-pointer items-center gap-3 px-5 py-3 text-left hover:bg-zinc-50">
                <UserAvatar name={m.name} avatarUrl={m.avatar_url} size="md" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-black">{m.name}</span>
                  <span className="block truncate text-[13px] text-zinc-600">{m.status === 'placed' ? m.title : m.email}</span>
                  {m.signed_version === null && <span className="block text-[13px] text-amber-800">Code of Conduct not signed</span>}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        {list.page && rows.length < list.page.total && (
          <button type="button" disabled={list.loading} onClick={() => void list.showMore()} className="h-12 w-full cursor-pointer text-[13px] font-medium text-black underline underline-offset-4 disabled:opacity-50">Show more ({list.page.total - rows.length} left)</button>
        )}
      </div>
    </Sheet>
  );
};
