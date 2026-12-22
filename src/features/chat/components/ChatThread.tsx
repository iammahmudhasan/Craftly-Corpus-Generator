import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft } from 'lucide-react';
import type { UnitChatMessage } from '../../../lib/workspaceChat';
import { threadItems } from '../chat.model';
import type { ChatEntry, OutgoingMessage } from '../chat.types';
import { useChatThread, type ChatSelf } from '../chatThread.controller';
import { ChatAvatar } from './chatUi';
import { Composer } from './Composer';
import { MessageBubble } from './MessageBubble';
import { MessageMenu } from './MessageMenu';

const NEAR_END_PX = 120;

interface ChatThreadProps {
  chat: ChatEntry;
  self: ChatSelf;
  draft: string;
  onDraft: (text: string) => void;
  onClose: () => void;
  onInfo: () => void;
  onChanged: () => void;
}

const Chip: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="mx-auto my-3 w-fit max-w-[85%] rounded-lg bg-white/90 px-3 py-1 text-center text-[12.5px] text-zinc-700 shadow-[0_1px_0.5px_rgba(0,0,0,0.1)] [overflow-wrap:anywhere]">{children}</p>
);

export const ChatThread: React.FC<ChatThreadProps> = ({ chat, self, draft, onDraft, onClose, onInfo, onChanged }) => {
  const thread = useChatThread(chat.key, self, onChanged);
  const { messages, outbox } = thread;
  const [replyTo, setReplyTo] = useState<UnitChatMessage | null>(null);
  const [menu, setMenu] = useState<{ message: UnitChatMessage; at: DOMRect } | null>(null);
  const [away, setAway] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const topBefore = useRef<{ id: string; fromEnd: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  const all: OutgoingMessage[] = useMemo(() => [...messages, ...outbox], [messages, outbox]);
  const items = useMemo(() => threadItems(all), [all]);
  const lastId = all[all.length - 1]?.id;
  const pendingIds = useMemo(() => new Set(outbox.map((m) => m.id)), [outbox]);

  // A chat opens at its end and follows new messages, unless the reader has scrolled up.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (topBefore.current && all[0]?.id !== topBefore.current.id) {
      el.scrollTop = el.scrollHeight - topBefore.current.fromEnd;
      topBefore.current = null;
    } else if (atEnd.current) el.scrollTop = el.scrollHeight;
  }, [items, all, replyTo]);
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    // The keyboard and a growing composer make the thread shorter.
    const watch = new ResizeObserver(() => {
      if (atEnd.current) el.scrollTop = el.scrollHeight;
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END_PX;
    setAway(!atEnd.current);
  };
  const toEnd = () => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  };
  const showEarlier = () => {
    const el = scroller.current;
    if (el && all[0]) topBefore.current = { id: all[0].id, fromEnd: el.scrollHeight - el.scrollTop };
    void thread.loadEarlier();
  };
  const send = (text: string) => {
    atEnd.current = true;
    thread.send(text, replyTo);
    onDraft('');
    setReplyTo(null);
  };
  const named = chat.kind !== 'direct';

  return (
    <>
      <header className="flex h-16 shrink-0 items-center gap-1 border-b border-zinc-200 bg-white px-1 lg:px-3">
        <button type="button" onClick={onClose} aria-label="Back to the chats" className="grid h-11 w-10 shrink-0 cursor-pointer place-items-center rounded-full text-black active:bg-zinc-100 lg:hidden"><ArrowLeft className="h-[22px] w-[22px]" aria-hidden="true" /></button>
        <button type="button" onClick={onInfo} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg px-1.5 py-1 text-left hover:bg-zinc-50">
          <ChatAvatar chat={chat} small />
          <span className="min-w-0">
            <span className="block truncate text-[16px] font-semibold leading-tight text-black">{chat.name}</span>
            <span className="block truncate text-[13px] text-zinc-600">{named ? `${chat.people} people` : chat.gone ? 'No longer in the company' : chat.title}</span>
          </span>
        </button>
      </header>

      <div className="relative min-h-0 flex-1">
        <div ref={scroller} onScroll={onScroll} role="log" aria-label={`Messages with ${chat.name}`} className="h-full overflow-y-auto overscroll-contain bg-[#EFEAE2] pb-3 pt-1">
          {thread.earlier !== 'none' && (
            <button type="button" disabled={thread.earlier === 'loading'} onClick={showEarlier} className="mx-auto mt-2 block h-9 cursor-pointer rounded-full bg-white px-4 text-[13px] font-medium text-black shadow-sm hover:bg-zinc-50 disabled:opacity-60">{thread.earlier === 'loading' ? 'Loading…' : 'Earlier messages'}</button>
          )}
          {thread.loading && all.length === 0 && <Chip>Loading…</Chip>}
          {!thread.loading && all.length === 0 && !thread.error && <Chip>{chat.kind === 'direct' ? `Only you and ${chat.name} can read this chat. Write the first message.` : 'No messages yet. Write the first one.'}</Chip>}
          {items.map((item) => {
            if (item.type === 'day') return <Chip key={item.id}>{item.label}</Chip>;
            const m = item.message;
            const own = m.sender_id === self.id;
            if (item.type === 'event') return <Chip key={item.id}>{own ? 'You' : m.sender_name} {m.body}</Chip>;
            return (
              <MessageBubble
                key={item.id}
                message={m}
                own={own}
                first={item.first}
                named={named}
                pending={pendingIds.has(m.id)}
                seen={thread.seen[m.id] ?? 0}
                others={chat.people - 1}
                onMenu={(at) => setMenu({ message: m, at })}
                onRetry={() => thread.retry(m)}
                onDiscard={() => thread.discard(m.id)}
                onQuote={() => m.reply_to_id && document.getElementById(`message-${m.reply_to_id}`)?.scrollIntoView({ block: 'center' })}
              />
            );
          })}
        </div>
        {away && lastId && (
          <button type="button" onClick={toEnd} aria-label="To the newest message" className="absolute bottom-4 right-4 grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-white text-zinc-700 shadow-md hover:text-black"><ArrowDown className="h-5 w-5" aria-hidden="true" /></button>
        )}
      </div>

      {thread.error && <p role="alert" className="shrink-0 bg-red-50 px-4 py-2 text-[13px] text-red-700">{thread.error}</p>}
      {chat.gone ? (
        <p className="shrink-0 bg-[#F0F2F5] px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-center text-[13px] text-zinc-700">{chat.name} is no longer in the company and gets no messages.</p>
      ) : (
        <Composer draft={draft} onDraft={onDraft} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} onSend={send} />
      )}

      {menu && (
        <MessageMenu
          at={menu.at}
          onClose={closeMenu}
          onReply={chat.gone ? undefined : () => setReplyTo(menu.message)}
          onCopy={() => void navigator.clipboard?.writeText(menu.message.body).catch(() => undefined)}
          onBump={chat.kind === 'room' ? () => void thread.bump(menu.message.id) : undefined}
          onDelete={menu.message.sender_id === self.id ? () => void thread.remove(menu.message.id) : undefined}
        />
      )}
    </>
  );
};
