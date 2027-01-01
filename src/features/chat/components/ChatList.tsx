import React, { useCallback, useState } from 'react';
import { Archive, ArchiveRestore, AtSign, BellOff, Check, ChevronDown, LockKeyhole, Mail, MailOpen, Pin, PinOff, SquarePen, Star } from 'lucide-react';
import { lastLine, listTime } from '../chat.model';
import type { ChatEntry, ChatPrefsChange } from '../chat.types';
import { useLongPress } from '../longPress';
import { useTyping } from '../typing';
import { ChatKeysNotice } from './ChatKeys';
import { ChatAvatar, SearchField } from './chatUi';
import { PopMenu } from './PopMenu';

const FILTERS = ['All', 'Unread', 'Groups'] as const;
type Filter = (typeof FILTERS)[number];

const Row: React.FC<{ chat: ChatEntry; open: boolean; userId: string; onOpen: () => void; onMenu: (at: DOMRect) => void }> = ({ chat, open, userId, onOpen, onMenu }) => {
  const hold = useLongPress(onMenu);
  const typing = useTyping(chat.key).length > 0;
  const news = chat.unread > 0 || chat.marked;
  return (
    <li className="group relative">
      <button type="button" {...hold} onClick={onOpen} aria-current={open ? 'true' : undefined} className={`flex w-full cursor-pointer items-center gap-3 px-4 text-left transition-colors [-webkit-touch-callout:none] lg:px-3 [@media(hover:none)]:select-none ${open ? 'bg-zinc-100' : 'hover:bg-zinc-50 active:bg-zinc-100'}`}>
        <ChatAvatar chat={chat} />
        <span className="min-w-0 flex-1 border-b border-zinc-100 py-3.5">
          <span className="flex items-baseline justify-between gap-3">
            <span className="truncate text-[15px] font-semibold text-black">{chat.name}</span>
            <span className={`shrink-0 text-[12px] tabular-nums ${news ? 'font-semibold text-black' : 'text-zinc-500'}`}>{listTime(chat.at)}</span>
          </span>
          <span className="mt-0.5 flex items-center justify-between gap-2">
            <span className={`flex min-w-0 flex-1 items-center gap-1 text-[13px] ${news ? 'font-medium text-zinc-900' : 'text-zinc-600'}`}>
              {typing ? <span className="font-medium text-violet-700">typing…</span> : (
                <>
                  {chat.last?.sender_id === userId && !chat.last.event && <Check className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-hidden="true" />}
                  <span className={`truncate ${chat.last?.deleted ? 'italic' : ''}`}>{lastLine(chat, userId)}</span>
                </>
              )}
            </span>
            {chat.muted && <BellOff className="h-4 w-4 shrink-0 text-zinc-500" aria-label="Muted" />}
            {chat.pinned_at && <Pin className="h-4 w-4 shrink-0 text-zinc-500" aria-label="Pinned" />}
            {chat.mentioned && chat.unread > 0 && <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-violet-600 text-snow"><AtSign className="h-3 w-3" aria-label="You are mentioned" /></span>}
            {news && (
              <span className={`grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-[11.5px] font-bold tabular-nums ${chat.muted ? 'bg-zinc-500 text-white' : 'bg-ink text-white'}`} aria-label={chat.unread ? `${chat.unread} new` : 'Marked as unread'}>{chat.unread > 99 ? '99+' : chat.unread || ''}</span>
            )}
          </span>
        </span>
      </button>
      <button type="button" aria-label={`Options for ${chat.name}`} aria-haspopup="menu" onClick={(e) => onMenu(e.currentTarget.getBoundingClientRect())} className="absolute bottom-3 right-2 grid h-7 w-7 cursor-pointer place-items-center rounded-full bg-white text-zinc-600 opacity-0 shadow focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:sr-only"><ChevronDown className="h-4 w-4" aria-hidden="true" /></button>
    </li>
  );
};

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
  onStarred: () => void;
  onPrefs: (key: string, change: ChatPrefsChange) => void;
}> = ({ chats, openKey, userId, canStart, note, onOpen, onNew, onKeys, onStarred, onPrefs }) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  const [archive, setArchive] = useState(false);
  const [menu, setMenu] = useState<{ key: string; at: DOMRect } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const wanted = search.trim().toLowerCase();
  const archived = chats.filter((c) => c.archived);
  const inArchive = archive && archived.length > 0;
  const chosen = menu ? chats.find((c) => c.key === menu.key) : undefined;
  const shown = chats.filter(
    // A search finds a chat wherever it is.
    (c) => (wanted || Boolean(c.archived) === inArchive) && (filter === 'All' || (filter === 'Unread' ? c.unread > 0 || c.marked || c.key === openKey : c.kind !== 'direct')) && (!wanted || c.name.toLowerCase().includes(wanted))
  );
  return (
    <>
      <header className="space-y-3 px-4 pb-2 lg:px-4 lg:pt-4">
        <div className="flex h-10 items-center justify-between gap-3">
          <h1 className="text-[24px] font-bold tracking-tight text-black">Chats</h1>
          <div className="flex items-center gap-2">
          <button type="button" onClick={onStarred} aria-label="Starred messages" title="Starred messages" className="grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-zinc-100 text-black hover:bg-zinc-200"><Star className="h-[18px] w-[18px]" aria-hidden="true" /></button>
          <button type="button" onClick={onKeys} aria-label="Chat encryption" title="Chat encryption" className="grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-zinc-100 text-black hover:bg-zinc-200">
            <LockKeyhole className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
          {canStart && (
            <button type="button" onClick={onNew} aria-label="New chat" title="New chat" className="grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-ink text-white hover:bg-zinc-800">
              <SquarePen className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          )}
          </div>
        </div>
        <ChatKeysNotice onOpen={onKeys} />
        <SearchField value={search} onChange={setSearch} label="Search chats" />
        <div role="group" aria-label="Show" className="flex gap-2">
          {FILTERS.map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={`h-8 cursor-pointer rounded-full px-3.5 text-[13px] font-medium ${filter === f ? 'bg-ink text-white' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}>{f}</button>
          ))}
        </div>
      </header>
      {note && <p role="status" className="px-4 py-6 text-center text-[13px] leading-relaxed text-zinc-600">{note}</p>}
      {!note && shown.length === 0 && <p className="px-4 py-6 text-center text-[13px] text-zinc-600">{wanted ? 'No chat with this name.' : filter === 'Unread' ? 'Nothing new.' : 'No chats yet.'}</p>}
      <ul className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain">
        {!wanted && archived.length > 0 && (
          <li><button type="button" onClick={() => setArchive(!inArchive)} aria-expanded={inArchive} className="flex h-12 w-full cursor-pointer items-center gap-4 px-7 text-left text-[14px] font-semibold text-black hover:bg-zinc-50 lg:px-6">{inArchive ? <ArchiveRestore className="h-5 w-5 text-zinc-600" aria-hidden="true" /> : <Archive className="h-5 w-5 text-zinc-600" aria-hidden="true" />}<span className="flex-1">{inArchive ? 'Back to all chats' : 'Archived'}</span>{!inArchive && <span className="text-[13px] font-medium tabular-nums text-zinc-600">{archived.length}</span>}</button></li>
        )}
        {shown.map((c) => <Row key={c.key} chat={c} open={c.key === openKey} userId={userId} onOpen={() => onOpen(c.key)} onMenu={(at) => setMenu({ key: c.key, at })} />)}
      </ul>
      {menu && chosen && (
        <PopMenu
          at={menu.at}
          label={`Options for ${chosen.name}`}
          onClose={closeMenu}
          items={[
            { label: chosen.pinned_at ? 'Unpin' : 'Pin to the top', icon: chosen.pinned_at ? PinOff : Pin, run: () => onPrefs(chosen.key, { pinned: !chosen.pinned_at }) },
            { label: chosen.unread || chosen.marked ? 'Mark as read' : 'Mark as unread', icon: chosen.unread || chosen.marked ? MailOpen : Mail, run: () => onPrefs(chosen.key, { unread: !(chosen.unread || chosen.marked) }) },
            { label: chosen.muted ? 'Unmute' : 'Mute', icon: BellOff, run: chosen.kind === 'room' ? undefined : () => onPrefs(chosen.key, { mute_hours: chosen.muted ? 0 : -1 }) },
            { label: chosen.archived ? 'Take out of the archive' : 'Archive', icon: Archive, run: () => onPrefs(chosen.key, { archived: !chosen.archived }) },
          ]}
        />
      )}
    </>
  );
};
