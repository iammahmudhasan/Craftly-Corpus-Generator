import React from 'react';
import { Loader2, Search } from 'lucide-react';
import { PEOPLE_FILTERS } from '../people.constants';
import type { usePeople } from '../people.controller';
import type { MemberRow } from '../people.types';
import { PeopleRows } from './PeopleRows';

interface PeopleDirectoryProps {
  people: ReturnType<typeof usePeople>;
  onOpen: (member: MemberRow) => void;
}

/** Everyone who joined: search by name, email or position, then open a person to place them. */
export const PeopleDirectory: React.FC<PeopleDirectoryProps> = ({ people, onOpen }) => {
  const { page } = people;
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
      <PeopleRows people={people} onOpen={onOpen} />
      {people.loading && !page && <Loader2 className="mx-auto mt-8 h-5 w-5 animate-spin text-zinc-500" aria-label="Loading" />}
    </div>
  );
};
