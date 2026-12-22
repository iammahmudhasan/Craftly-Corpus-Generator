import React from 'react';
import { ChevronRight, Loader2, Search } from 'lucide-react';
import { UserAvatar } from '../../../components/UserAvatar';
import { PEOPLE_FILTERS } from '../people.constants';
import type { usePeople } from '../people.controller';
import type { MemberRow } from '../people.types';

interface PeopleDirectoryProps {
  people: ReturnType<typeof usePeople>;
  onOpen: (member: MemberRow) => void;
}

function rowNote(m: MemberRow): string {
  if (m.status === 'dismissed') return 'Dismissed';
  if (m.status === 'waiting') return 'No position yet';
  return m.branch ? `${m.title} · ${m.branch}` : m.title;
}

/** Everyone who joined: search by name, email or position, then open a person to place them. */
export const PeopleDirectory: React.FC<PeopleDirectoryProps> = ({ people, onOpen }) => {
  const { page } = people;
  const version = page?.conduct?.version ?? null;
  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
        <input
          type="search"
          value={people.search}
          onChange={(e) => people.setSearch(e.target.value)}
          placeholder="Search by name, email or position"
          aria-label="Search people"
          className="h-12 w-full rounded-xl border border-zinc-300 bg-white pl-11 pr-4 text-[14px] text-black placeholder:text-zinc-500 focus:border-black focus:outline-none"
        />
      </div>
      <div className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
        {PEOPLE_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => people.setFilter(f.id)}
            aria-pressed={people.filter === f.id}
            className={`h-9 shrink-0 cursor-pointer rounded-full border px-3.5 text-[13px] font-medium ${
              people.filter === f.id ? 'border-black bg-black text-white' : 'border-zinc-300 bg-white text-zinc-700 hover:border-black'
            }`}
          >
            {f.label}
            {page && <span className="ml-1.5 tabular-nums opacity-70">{page.counts[f.id]}</span>}
          </button>
        ))}
      </div>

      {people.error && <p role="alert" className="mt-4 text-[13px] text-red-600">{people.error}</p>}
      {page && page.rows.length === 0 && <p className="mt-8 text-center text-[13px] text-zinc-600">Nobody matches.</p>}
      {page && page.rows.length > 0 && (
        <ul className="mt-4 divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200 bg-white">
          {page.rows.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => onOpen(m)} className="flex w-full cursor-pointer items-center gap-3.5 px-4 py-3 text-left hover:bg-zinc-50">
                <UserAvatar name={m.name} avatarUrl={m.avatar_url} size="md" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-black">{m.name}</span>
                  <span className="block truncate text-[12px] text-zinc-600">{m.email}</span>
                  <span className="block truncate text-[12px] font-medium text-black sm:hidden">{rowNote(m)}</span>
                </span>
                <span className="hidden min-w-0 max-w-[45%] text-right sm:block">
                  <span className={`block truncate text-[13px] ${m.status === 'placed' || m.status === 'member' ? 'font-medium text-black' : 'text-zinc-600'}`}>{rowNote(m)}</span>
                  {version !== null && m.status !== 'dismissed' && (
                    <span className="block text-[12px] text-zinc-600">{m.signed_version === version ? 'Signed' : 'Not signed yet'}</span>
                  )}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {people.loading && !page && <Loader2 className="mx-auto mt-8 h-5 w-5 animate-spin text-zinc-500" aria-label="Loading" />}
      {page && page.rows.length < page.total && (
        <button type="button" onClick={() => void people.showMore()} disabled={people.loading} className="mt-4 h-10 w-full cursor-pointer rounded-xl border border-zinc-300 text-[13px] font-medium text-black hover:border-black disabled:opacity-50">
          Show more ({page.total - page.rows.length} left)
        </button>
      )}
    </div>
  );
};
