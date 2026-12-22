import React, { useState } from 'react';
import { ChevronRight, Search, Users } from 'lucide-react';
import { Banner, Empty, FIELD, SMALL_LIGHT } from '../../../components/formControls';
import { UserAvatar } from '../../../components/UserAvatar';
import { MessageButton, useCanStartChat } from '../../chat';
import { useUnitPeople } from '../departments.controller';
import { TODAY_LABELS, memberNote } from '../departments.model';
import type { UnitKey, UnitMember } from '../departments.types';

const Row: React.FC<{ member: UnitMember; self: boolean }> = ({ member: m, self }) => (
  <>
    <UserAvatar name={m.name} avatarUrl={m.avatar_url} size="md" />
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-semibold text-black">{m.name}{self && <span className="font-normal text-zinc-600"> (you)</span>}</span>
      <span className="block truncate text-[13px] text-zinc-600">{memberNote(m)}</span>
    </span>
    {m.activity && (
      <span className="shrink-0 text-right text-[13px]">
        <span className={`block ${m.activity.today ? 'font-medium text-emerald-700' : 'text-zinc-600'}`}>{m.activity.today ? TODAY_LABELS[m.activity.today] : 'Not in today'}</span>
        <span className="block tabular-nums text-zinc-600">{m.activity.active_days} of 30 days</span>
      </span>
    )}
  </>
);

export const MembersPane: React.FC<{ unit: UnitKey; userId: string; canOpenAll: boolean; onOpen: (member: UnitMember) => void }> = ({ unit, userId, canOpenAll, onOpen }) => {
  const list = useUnitPeople(unit);
  const { page } = list;
  const canMessage = useCanStartChat();
  const [chatError, setChatError] = useState<string | null>(null);
  if (page && page.total === 0 && !list.search) {
    return <Empty icon={Users} title="Nobody here yet" text="People appear here as soon as they get a position in this department." />;
  }
  return (
    <div className="space-y-4">
      {((page?.total ?? 0) > 8 || list.search) && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
          <input type="search" value={list.search} onChange={(e) => list.setSearch(e.target.value)} placeholder="Search by name or position" aria-label="Search people" className={`${FIELD} h-12 !pl-11`} />
        </div>
      )}
      {list.error && <Banner banner={{ kind: 'err', text: list.error }} />}
      {chatError && <Banner banner={{ kind: 'err', text: chatError }} />}
      {!page && list.loading && <p className="text-[13px] text-zinc-600">Loading…</p>}
      {page && page.rows.length === 0 && <p className="py-4 text-center text-[13px] text-zinc-600">Nobody matches.</p>}
      {page && page.rows.length > 0 && (
        <ul className="divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200 bg-white">
          {page.rows.map((m) => (
            <li key={m.id} className="flex items-center">
              {canOpenAll || m.activity ? (
                <button type="button" onClick={() => onOpen(m)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-zinc-50">
                  <Row member={m} self={m.id === userId} />
                  <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
                </button>
              ) : (
                <div className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3"><Row member={m} self={false} /></div>
              )}
              {canMessage && m.id !== userId && <span className="border-l border-zinc-100 px-1.5"><MessageButton compact userId={m.id} name={m.name} onError={setChatError} /></span>}
            </li>
          ))}
        </ul>
      )}
      {page && page.rows.length < page.total && (
        <button type="button" disabled={list.loading} onClick={() => void list.showMore()} className={`${SMALL_LIGHT} w-full`}>Show more ({page.total - page.rows.length} left)</button>
      )}
    </div>
  );
};
