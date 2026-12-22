import React, { useState } from 'react';
import { Check, LockKeyhole, SquarePen } from 'lucide-react';
import { lastLine, listTime } from '../chat.model';
import type { ChatEntry } from '../chat.types';
import { ChatKeysNotice } from './ChatKeys';
import { ChatAvatar, SearchField } from './chatUi';

const FILTERS = ['All', 'Unread', 'Groups'] as const;
type Filter = (typeof FILTERS)[number];

const Row: React.FC<{ chat: ChatEntry; open: boolean; userId: string; onOpen: () => void }> = ({ chat, open, userId, onOpen }) => (
  <li>
    <button type="button" onClick={onOpen} aria-current={open ? 'true' : undefined} className={`flex w-full cursor-pointer items-center gap-3 px-4 text-left transition-colors lg:px-3 ${open ? 'bg-zinc-100' : 'hover:bg-zinc-50 active:bg-zinc-100'}`}>
      <ChatAvatar chat={chat} />
      <span className="min-w-0 flex-1 border-b border-zinc-100 py-3.5">
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate text-[15px] font-semibold text-black">{chat.name}</span>
          <span className={`shrink-0 text-[12px] tabular-nums ${chat.unread ? 'font-semibold text-green-700' : 'text-zinc-500'}`}>{listTime(chat.at)}</span>
        </span>
        <span className="mt-0.5 flex items-center justify-between gap-3">
          <span className={`flex min-w-0 items-center gap-1 text-[13px] ${chat.unread ? 'font-medium text-zinc-900' : 'text-zinc-600'}`}>
            {chat.last?.sender_id === userId && !chat.last.event && <Check className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-hidden="true" />}
            <span className={`truncate ${chat.last?.deleted ? 'italic' : ''}`}>{lastLine(chat, userId)}</span>
          </span>
          {chat.unread > 0 && (
            <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-green-700 px-1.5 text-[11.5px] font-bold tabular-nums text-white" aria-label={`${chat.unread} new`}>{chat.unread > 99 ? '99+' : chat.unread}</span>
          )}
        </span>
      </span>
    </button>
  </li>
);

/** Every room, private chat and group, the newest first. */
export const ChatList: React.FC<{
  chats: ChatEntry[];
  openKey: string | null;
  userId: string;
  canStart: boolean;
  note: string | null;
  onOpen: (key: string) => void;
  onNew: () => void;
  onKeys: () => void;
}> = ({ chats, openKey, userId, canStart, note, onOpen, onNew, onKeys }) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  const wanted = search.trim().toLowerCase();
  const shown = chats.filter(
    (c) => (filter === 'All' || (filter === 'Unread' ? c.unread > 0 || c.key === openKey : c.kind !== 'direct')) && (!wanted || c.name.toLowerCase().includes(wanted))
  );
  return (
    <>
      <header className="space-y-3 px-4 pb-2 lg:px-4 lg:pt-4">
        <div className="flex h-10 items-center justify-between gap-3">
          <h1 className="text-[24px] font-bold tracking-tight text-black">Chats</h1>
          <div className="flex items-center gap-2">
          <button type="button" onClick={onKeys} aria-label="Chat encryption" title="Chat encryption" className="grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-zinc-100 text-black hover:bg-zinc-200">
            <LockKeyhole className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
          {canStart && (
            <button type="button" onClick={onNew} aria-label="New chat" title="New chat" className="grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-[#09090B] text-white hover:bg-zinc-800">
              <SquarePen className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          )}
          </div>
        </div>
        <ChatKeysNotice onOpen={onKeys} />
        <SearchField value={search} onChange={setSearch} label="Search chats" />
        <div role="group" aria-label="Show" className="flex gap-2">
          {FILTERS.map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={`h-8 cursor-pointer rounded-full px-3.5 text-[13px] font-medium ${filter === f ? 'bg-green-100 text-green-900' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}>{f}</button>
          ))}
        </div>
      </header>
      {note && <p className="px-4 py-6 text-center text-[13px] leading-relaxed text-zinc-600">{note}</p>}
      {!note && shown.length === 0 && <p className="px-4 py-6 text-center text-[13px] text-zinc-600">{wanted ? 'No chat with this name.' : filter === 'Unread' ? 'Nothing new.' : 'No chats yet.'}</p>}
      <ul className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain">
        {shown.map((c) => <Row key={c.key} chat={c} open={c.key === openKey} userId={userId} onOpen={() => onOpen(c.key)} />)}
      </ul>
    </>
  );
};
