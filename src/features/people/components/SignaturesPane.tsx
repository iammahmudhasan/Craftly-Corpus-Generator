import React from 'react';
import { ChevronRight, Loader2, Search } from 'lucide-react';
import { UserAvatar } from '../../../components/UserAvatar';
import { IDENTITY_KINDS } from '../../conduct';
import { SIGNING_FILTERS } from '../people.constants';
import { useSignatures } from '../people.controller';
import type { MemberRow, SignatureRow } from '../people.types';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

const Note: React.FC<{ row: SignatureRow }> = ({ row }) => {
  if (row.signing === 'never') return <span className="text-zinc-600">Has not come in yet</span>;
  if (row.signing === 'unsigned') return <span className="text-zinc-600">{row.last_seen_at ? `Last seen ${when(row.last_seen_at)}` : 'Has signed in'}</span>;
  return (
    <>
      <span className="block font-medium text-black">Signed {when(row.signed_at!)}</span>
      <span className="block text-[12px] text-zinc-600">
        {IDENTITY_KINDS.find((k) => k.id === row.id_kind)?.label} · {row.opened_at ? `opened ${when(row.opened_at)}` : 'not opened yet'}
      </span>
    </>
  );
};

/** Who has signed, who came in without signing, and who has not come in. Opening a person shows the signature and document. */
export const SignaturesPane: React.FC<{ onOpen: (member: MemberRow) => void }> = ({ onOpen }) => {
  const list = useSignatures();
  const { page } = list;
  if (page && page.version === null) return <p className="text-[14px] text-zinc-600">No Code of Conduct is published yet, so nobody has been asked to sign.</p>;
  return (
    <div>
      <div role="group" aria-label="Show" className="grid grid-cols-3 gap-2 sm:gap-3">
        {SIGNING_FILTERS.map((f) => {
          const on = list.filter === f.id;
          return (
            <button key={f.id} type="button" aria-pressed={on} onClick={() => list.setFilter(f.id)} className={`cursor-pointer rounded-2xl border px-3 py-4 text-left sm:px-5 ${on ? 'border-black bg-black text-white' : 'border-zinc-200 bg-white text-black hover:border-black'}`}>
              <span className="block text-[28px] font-bold leading-none tabular-nums sm:text-[34px]">{page ? page.counts[f.id] : '–'}</span>
              <span className={`mt-2 block text-[12px] leading-snug sm:text-[13px] ${on ? 'text-zinc-300' : 'text-zinc-600'}`}>{f.label}</span>
            </button>
          );
        })}
      </div>
      <div className="relative mt-4">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
        <input type="search" value={list.search} onChange={(e) => list.setSearch(e.target.value)} placeholder="Search by name, email or position" aria-label="Search signatures" className="h-12 w-full rounded-xl border border-zinc-300 bg-white pl-11 pr-4 text-[14px] text-black placeholder:text-zinc-500 focus:border-black focus:outline-none" />
      </div>
      {list.error && <p role="alert" className="mt-4 text-[13px] text-red-600">{list.error}</p>}
      {!page && list.loading && <Loader2 className="mx-auto mt-8 h-5 w-5 animate-spin text-zinc-500" aria-label="Loading" />}
      {page && page.rows.length === 0 && <p className="mt-8 text-center text-[13px] text-zinc-600">{list.search ? 'Nobody matches.' : 'Nobody here.'}</p>}
      {page && page.rows.length > 0 && (
        <ul className="mt-4 divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200 bg-white">
          {page.rows.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => onOpen(m)} className="flex w-full cursor-pointer items-center gap-3.5 px-4 py-3 text-left hover:bg-zinc-50">
                <UserAvatar name={m.name} avatarUrl={m.avatar_url} size="md" />
                <span className="min-w-0 flex-1 sm:flex sm:items-center sm:justify-between sm:gap-6">
                  <span className="block min-w-0">
                    <span className="block truncate text-[14px] font-semibold text-black">{m.legal_name ?? m.name}</span>
                    <span className="block truncate text-[12px] text-zinc-600">{m.legal_name && m.legal_name !== m.name ? `${m.name} · ${m.email}` : m.email}</span>
                  </span>
                  <span className="mt-1 block text-[13px] sm:mt-0 sm:shrink-0 sm:text-right"><Note row={m} /></span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {page && page.rows.length < page.total && (
        <button type="button" onClick={() => void list.showMore()} disabled={list.loading} className="mt-4 h-11 w-full cursor-pointer rounded-xl border border-zinc-300 text-[13px] font-medium text-black hover:border-black disabled:opacity-50">
          Show more ({page.total - page.rows.length} left)
        </button>
      )}
    </div>
  );
};
