import React, { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { UserAvatar } from '../../../components/UserAvatar';
import { findChatPeople } from '../chat.service';
import type { ChatPerson } from '../chat.types';
import { SearchField } from './chatUi';

/** Finds people by name or position. With `picked` a tap ticks somebody, without it a tap chooses. */
export const PeoplePicker: React.FC<{
  picked?: ChatPerson[];
  hidden?: ReadonlySet<string>;
  busy?: boolean;
  top?: React.ReactNode;
  onTap: (person: ChatPerson) => void;
}> = ({ picked, hidden, busy, top, onTap }) => {
  const [search, setSearch] = useState('');
  const [people, setPeople] = useState<ChatPerson[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(
      () =>
        findChatPeople(search).then(
          (rows) => {
            if (!live) return;
            setPeople(rows);
            setError(null);
          },
          (err: unknown) => live && setError(err instanceof Error ? err.message : String(err))
        ),
      search ? 250 : 0
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [search]);
  const shown = people?.filter((p) => !hidden?.has(p.id));

  return (
    <>
      <div className="shrink-0 space-y-3 px-5 pb-3 pt-1">
        <SearchField value={search} onChange={setSearch} label="Search by name or position" />
        {picked && picked.length > 0 && (
          <ul aria-label="Chosen" className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
            {picked.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => onTap(p)} aria-label={`Take out ${p.name}`} className="flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-zinc-100 pl-1 pr-2 text-[13px] text-black hover:bg-zinc-200">
                  <UserAvatar name={p.name} avatarUrl={p.avatar_url} size="xs" />
                  <span className="max-w-32 truncate">{p.name}</span>
                  <X className="h-3.5 w-3.5 text-zinc-600" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {error && <p role="alert" className="mx-5 mb-3 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</p>}
      <div className="h-[60dvh] min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3 sm:h-[420px]">
        {top}
        {!shown && !error && <p className="px-5 py-3 text-[13px] text-zinc-600">Loading…</p>}
        {shown?.length === 0 && <p className="px-5 py-6 text-center text-[13px] text-zinc-600">Nobody found.</p>}
        <ul>
          {shown?.map((p) => {
            const on = picked?.some((x) => x.id === p.id) ?? false;
            return (
              <li key={p.id}>
                <button type="button" disabled={busy} aria-pressed={picked ? on : undefined} onClick={() => onTap(p)} className="flex w-full cursor-pointer items-center gap-3 px-5 py-2.5 text-left hover:bg-zinc-50 disabled:cursor-default">
                  <UserAvatar name={p.name} avatarUrl={p.avatar_url} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-semibold text-black">{p.name}</span>
                    <span className="block truncate text-[13px] text-zinc-600">{p.title}</span>
                  </span>
                  {picked && (
                    <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border ${on ? 'border-[#09090B] bg-[#09090B] text-white' : 'border-zinc-300'}`} aria-hidden="true">{on && <Check className="h-4 w-4" />}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        {people?.length === 100 && <p className="px-5 py-3 text-center text-[13px] text-zinc-600">Search to find more people.</p>}
      </div>
    </>
  );
};
