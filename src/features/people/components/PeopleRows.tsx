import React from 'react';
import { ChevronRight } from 'lucide-react';
import { UserAvatar } from '../../../components/UserAvatar';
import type { usePeople } from '../people.controller';
import type { MemberRow } from '../people.types';

function rowNote(m: MemberRow): string {
  if (m.status === 'dismissed') return 'Dismissed';
  if (m.status === 'waiting') return 'No position yet';
  return m.branch ? `${m.title} · ${m.branch}` : m.title;
}

/** The people found, each opening their record. */
export const PeopleRows: React.FC<{ people: ReturnType<typeof usePeople>; onOpen: (member: MemberRow) => void }> = ({ people, onOpen }) => {
  const { page } = people;
  const version = page?.conduct?.version ?? null;
  if (!page || page.rows.length === 0) return null;
  return (
    <>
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
      {page.rows.length < page.total && (
        <button type="button" onClick={() => void people.showMore()} disabled={people.loading} className="mt-4 h-10 w-full cursor-pointer rounded-xl border border-zinc-300 text-[13px] font-medium text-black hover:border-black disabled:opacity-50">
          Show more ({page.total - page.rows.length} left)
        </button>
      )}
    </>
  );
};
