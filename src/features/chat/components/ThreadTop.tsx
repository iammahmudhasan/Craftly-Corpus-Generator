import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronUp, Pin, Presentation, Search, X } from 'lucide-react';
import { inShort } from '../chat.model';
import type { ChatEntry, ShownMessage } from '../chat.types';
import { CallButtons } from '../calls/components/CallButtons';
import { useTyping } from '../typing';
import { ChatAvatar } from './chatUi';

const ROUND = 'grid h-11 w-10 shrink-0 cursor-pointer place-items-center rounded-full text-black hover:bg-zinc-100 disabled:cursor-default disabled:text-zinc-400 disabled:hover:bg-transparent';

interface ThreadHeaderProps {
  chat: ChatEntry;
  nameOf: (id: string) => string | undefined;
  /** Null hides the call buttons. */
  callReady: boolean | null;
  /** May start a meeting of this group. */
  maySummon: boolean;
  onClose: () => void;
  onInfo: () => void;
  onSearch: () => void;
}

/** Who one is talking to, who is writing, and the buttons for search and calls. */
export const ThreadHeader: React.FC<ThreadHeaderProps> = ({ chat, nameOf, callReady, maySummon, onClose, onInfo, onSearch }) => {
  const typing = useTyping(chat.key);
  const named = chat.kind !== 'direct';
  const writes = typing.length === 0 ? null : !named ? 'typing…' : typing.length === 1 ? `${nameOf(typing[0])?.split(' ')[0] ?? 'Somebody'} is typing…` : `${typing.length} people are typing…`;
  return (
    <header className="flex h-16 shrink-0 items-center gap-1 border-b border-zinc-200 bg-white px-1 lg:px-3">
      <button type="button" onClick={onClose} aria-label="Back to the chats" className={`${ROUND} lg:hidden`}><ArrowLeft className="h-[22px] w-[22px]" aria-hidden="true" /></button>
      <button type="button" onClick={onInfo} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg px-1.5 py-1 text-left hover:bg-zinc-50">
        <ChatAvatar chat={chat} small />
        <span className="min-w-0">
          <span className="block truncate text-[16px] font-semibold leading-tight text-black">{chat.name}</span>
          <span aria-live="polite" className={`block truncate text-[13px] ${writes ? 'font-medium text-violet-700' : 'text-zinc-600'}`}>{writes ?? (named ? `${chat.people} people` : chat.gone ? 'No longer in the company' : chat.title)}</span>
        </span>
      </button>
      <button type="button" onClick={onSearch} aria-label="Search in this chat" title="Search" className={ROUND}><Search className="h-5 w-5" aria-hidden="true" /></button>
      {maySummon && <button type="button" onClick={() => (window.location.hash = `meetings/new/${chat.key}`)} aria-label="Start a meeting" title="Start a meeting of this group" className={ROUND}><Presentation className="h-5 w-5" aria-hidden="true" /></button>}
      {callReady !== null && <CallButtons unitKey={chat.key} name={chat.name} title={chat.kind === 'direct' ? chat.title : null} ready={callReady} />}
    </header>
  );
};

/** The pinned messages, one at a time; a tap goes to it and shows the next. */
export const PinnedBar: React.FC<{ pins: ShownMessage[]; onGo: (id: string) => void }> = ({ pins, onGo }) => {
  const [turn, setTurn] = useState(0);
  if (!pins.length) return null;
  const at = turn % pins.length;
  const pin = pins[at];
  return (
    <button type="button" onClick={() => { onGo(pin.id); setTurn(at + 1); }} aria-label="Go to the pinned message" className="flex h-12 shrink-0 cursor-pointer items-center gap-3 border-b border-zinc-200 bg-white px-4 text-left hover:bg-zinc-50">
      <Pin className="h-4 w-4 shrink-0 text-violet-700" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] font-medium leading-4 text-zinc-600">{pins.length > 1 ? `Pinned ${at + 1} of ${pins.length}` : 'Pinned'}</span>
        <span className="block truncate text-[14px] leading-5 text-black">{pin.state ? 'Encrypted message' : inShort(pin.body, pin.files, pin.extra)}</span>
      </span>
    </button>
  );
};

/** The server cannot search locked messages, so this looks through what the device has opened and fetches further back. */
const LOOK_BACK = 3_000;

export const ThreadSearch: React.FC<{ messages: ShownMessage[]; more: boolean; loadEarlier: () => Promise<boolean>; onFound: (id: string | null) => void; onClose: () => void }> = ({ messages, more, loadEarlier, onFound, onClose }) => {
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const wanted = text.trim().toLowerCase();
  const found = useMemo(
    () => (wanted.length < 2 ? [] : messages.filter((m) => !m.deleted_at && !m.is_event && !m.state && `${m.body} ${(m.files ?? []).map((f) => f.name).join(' ')} ${m.extra?.poll?.options.join(' ') ?? ''}`.toLowerCase().includes(wanted)).map((m) => m.id).reverse()),
    [messages, wanted]
  );
  const looking = wanted.length > 1 && more && messages.length < LOOK_BACK;
  useEffect(() => {
    if (!looking) return;
    const timer = window.setTimeout(() => void loadEarlier(), 250);
    return () => window.clearTimeout(timer);
    // One page after the other, until everything was looked through.
  }, [looking, messages.length]);
  const id = found[Math.min(at, found.length - 1)] ?? null;
  useEffect(() => onFound(id), [id]);
  useEffect(() => () => onFound(null), []);
  const step = (by: number) => setAt((n) => (Math.min(n, found.length - 1) + by + found.length) % found.length);
  return (
    <div role="search" className="flex h-14 shrink-0 items-center gap-1 border-b border-zinc-200 bg-white px-3">
      <input
        type="search"
        autoFocus
        value={text}
        onChange={(e) => { setText(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
          if (e.key === 'Enter' && found.length) step(e.shiftKey ? -1 : 1);
        }}
        aria-label="Search in this chat"
        placeholder="Search in this chat"
        className="h-10 min-w-0 flex-1 rounded-full bg-zinc-100 px-4 text-base text-black placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-black sm:text-sm"
      />
      <span aria-live="polite" className="shrink-0 px-1.5 text-[13px] tabular-nums text-zinc-600">{wanted.length < 2 ? '' : found.length ? `${Math.min(at, found.length - 1) + 1} of ${found.length}` : looking ? 'Looking…' : 'Nothing'}</span>
      <button type="button" disabled={!found.length} onClick={() => step(1)} aria-label="Earlier result" className={ROUND}><ChevronUp className="h-5 w-5" aria-hidden="true" /></button>
      <button type="button" disabled={!found.length} onClick={() => step(-1)} aria-label="Later result" className={ROUND}><ChevronDown className="h-5 w-5" aria-hidden="true" /></button>
      <button type="button" onClick={onClose} aria-label="Close the search" className={ROUND}><X className="h-5 w-5" aria-hidden="true" /></button>
    </div>
  );
};
