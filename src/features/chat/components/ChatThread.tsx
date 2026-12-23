import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Lock } from 'lucide-react';
import { callOf, meetingOf, threadItems } from '../chat.model';
import { onGoal } from '../chat.navigation';
import { startDirectChat } from '../chat.service';
import { isCard } from '../crypto/extra';
import { useStagedFiles } from '../files/staged.controller';
import type { ChatEntry, OutgoingMessage, ShownMessage } from '../chat.types';
import { usePeopleKeys } from '../chatKeys.controller';
import { useChatThread, type ChatSelf } from '../chatThread.controller';
import { useKeyState } from '../crypto/session';
import { KeysClosed } from './ChatKeys';
import { beginCall } from '../calls/callSession';
import { CallCard } from '../calls/components/CallCard';
import { MeetingLine } from './MeetingLine';
import { JoinCallBar } from '../calls/components/CallButtons';
import { useChatPeople } from '../people.controller';
import { typed } from '../typing';
import { Composer } from './Composer';
import { MediaViewer } from './MediaViewer';
import { useThreadMotion } from '../thread.motion';
import { MessageBubble } from './MessageBubble';
import { MessageMenu } from './MessageMenu';
import { ThreadDialogs, type ThreadDialog } from './ThreadDialogs';
import { PinnedBar, ThreadHeader, ThreadSearch } from './ThreadTop';

const NEAR_END_PX = 120;
/** As the database allows. */
const EDIT_MS = 15 * 60_000;

interface ChatThreadProps {
  chat: ChatEntry;
  /** Where a message can be forwarded to. */
  chats: ChatEntry[];
  canStart: boolean;
  onOpenChat: (key: string) => void;
  self: ChatSelf;
  draft: string;
  onDraft: (text: string) => void;
  onClose: () => void;
  onInfo: () => void;
  onChanged: () => void;
}

const Chip: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="mx-auto my-3 w-fit max-w-[85%] px-3 py-1 text-center text-[12.5px] font-semibold text-zinc-600 [overflow-wrap:anywhere]">{children}</p>
);

export const ChatThread: React.FC<ChatThreadProps> = ({ chat, chats, onOpenChat, canStart, self, draft, onDraft, onClose, onInfo, onChanged }) => {
  const thread = useChatThread(chat.key, self, onChanged);
  const { messages, outbox } = thread;
  const [replyTo, setReplyTo] = useState<ShownMessage | null>(null);
  const [menu, setMenu] = useState<{ message: ShownMessage; at: DOMRect } | null>(null);
  const [editing, setEditing] = useState<ShownMessage | null>(null);
  const [editText, setEditText] = useState('');
  const [dialog, setDialog] = useState<ThreadDialog | null>(null);
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState<string | null>(null);
  const [marked, setMarked] = useState<string | null>(null);
  const [goal, setGoal] = useState<string | null>(null);
  const people = useChatPeople(chat, self);
  const others = useMemo(() => (chat.kind === 'direct' ? [] : people.filter((p) => p.id !== self.id)), [chat.kind, people, self.id]);
  const [media, setMedia] = useState<string | null>(null);
  const staged = useStagedFiles();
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
  const track = useRef<HTMLDivElement>(null);
  const { remember } = useThreadMotion(track, useMemo(() => all.map((m) => m.id), [all]), () => {
    const el = scroller.current;
    if (!el) return false;
    if (topBefore.current && all[0]?.id !== topBefore.current.id) {
      el.scrollTop = el.scrollHeight - topBefore.current.fromEnd;
      topBefore.current = null;
      return false;
    }
    if (atEnd.current) el.scrollTop = el.scrollHeight;
    return atEnd.current;
  }, replyTo);
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    // The keyboard and a growing composer make the thread shorter.
    const watch = new ResizeObserver(() => {
      if (!atEnd.current) return;
      el.scrollTop = el.scrollHeight;
      remember();
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [remember]);
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END_PX;
    setAway(!atEnd.current);
    if (atEnd.current) remember();
  };
  const toEnd = () => {
    const el = scroller.current;
    el?.scrollTo({ top: el.scrollHeight, behavior: el.scrollHeight - el.scrollTop < 6 * el.clientHeight ? 'smooth' : 'auto' });
  };
  const showEarlier = () => {
    const el = scroller.current;
    if (el && all[0]) topBefore.current = { id: all[0].id, fromEnd: el.scrollHeight - el.scrollTop };
    void thread.loadEarlier();
  };
  // Goes to a message, also when it has to be loaded first.
  useEffect(() => {
    if (!goal || thread.loading) return;
    const node = document.getElementById(`message-${goal}`);
    if (!node) {
      if (thread.earlier === 'none') setGoal(null);
      else if (thread.earlier === 'more') void thread.loadEarlier();
      return;
    }
    atEnd.current = false;
    node.scrollIntoView({ block: 'center' });
    setMarked(goal);
    setGoal(null);
  }, [goal, messages, thread.earlier, thread.loading]);
  useEffect(() => {
    if (found) setGoal(found);
  }, [found]);
  useEffect(() => {
    if (!marked) return;
    const timer = window.setTimeout(() => setMarked(null), 1_600);
    return () => window.clearTimeout(timer);
  }, [marked]);
  // A starred message opens its chat with the place in it.
  useEffect(() => onGoal(chat.key, setGoal), [chat.key]);
  const keysReady = useKeyState().status === 'ready';
  const send: React.ComponentProps<typeof Composer>['onSend'] = (text, files = staged.files, mentions) => {
    if (editing) {
      if (text !== editing.body) void thread.mark(editing, { kind: 'edit', text, mentions });
      setEditing(null);
      return;
    }
    atEnd.current = true;
    thread.send(text, replyTo, files, mentions ? { mentions } : undefined);
    staged.clear();
    if (text) onDraft('');
    setReplyTo(null);
  };
  const gallery = useMemo(() => messages.flatMap((m) => (m.files ?? []).filter((f) => f.kind === 'image' || f.kind === 'video').map((note) => ({ note, by: m.sender_name, at: m.created_at }))), [messages]);
  const chosen = menu ? (messages.find((m) => m.id === menu.message.id) ?? null) : null;
  const own = chosen?.sender_id === self.id;
  const canWrite = !chat.gone && keysReady && (!chat.admins_send || chat.admin);
  const named = chat.kind !== 'direct';
  const keys = usePeopleKeys(chat.key, chat.people);
  const nameOf = (id: string) => (id === chat.other_id ? chat.name : (chat.members.find((m) => m.id === id)?.name ?? people.find((p) => p.id === id)?.name ?? messages.find((m) => m.sender_id === id)?.sender_name));
  const changed = keys?.changed.filter((id) => id !== self.id).map(nameOf).filter(Boolean) ?? [];

  return (
    <>
      {searching ? (
        <ThreadSearch messages={messages} more={thread.earlier !== 'none'} loadEarlier={thread.loadEarlier} onFound={setFound} onClose={() => setSearching(false)} />
      ) : (
        <ThreadHeader chat={chat} nameOf={nameOf} onClose={onClose} onInfo={onInfo} onSearch={() => setSearching(true)}
          maySummon={canStart && canWrite && chat.kind === 'group'}
          callReady={chat.kind !== 'room' && chat.people <= 32 && canWrite ? named || !keys || keys.ready.includes(chat.other_id ?? '') : null} />
      )}
      <PinnedBar pins={thread.pins} onGo={setGoal} />
      <JoinCallBar unitKey={chat.key} />

      <div className="relative min-h-0 flex-1" {...(canWrite ? staged.dropTarget : {})}>
        {staged.over && <p className="pointer-events-none absolute inset-3 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-black bg-white/90 text-[15px] font-semibold text-black">Drop the files here</p>}
        <div ref={scroller} onScroll={onScroll} role="log" aria-label={`Messages with ${chat.name}`} className="h-full overflow-y-auto overscroll-contain bg-paper">
          {/* The outer box keeps its size, so a glide never changes how far one can scroll. */}
          <div className="overflow-clip"><div ref={track} className="pb-3 pt-1">
          {thread.earlier !== 'none' && (
            <button type="button" disabled={thread.earlier === 'loading'} onClick={showEarlier} className="mx-auto mt-2 block h-9 cursor-pointer rounded-full border border-zinc-300 bg-white px-4 text-[13px] font-medium text-black hover:bg-zinc-50 disabled:opacity-60">{thread.earlier === 'loading' ? 'Loading…' : 'Earlier messages'}</button>
          )}
          {thread.earlier === 'none' && !thread.loading && (
            <p className="mx-auto mt-3 w-fit max-w-[88%] px-3 py-1.5 text-center text-[12.5px] leading-relaxed text-zinc-600">
              <Lock className="mr-1.5 inline h-3.5 w-3.5 text-violet-700 align-[-2px]" aria-hidden="true" />
{messages[0]?.before ? 'New messages: only' : 'Only'} {named ? 'the people in this chat' : 'you two'} can read {messages[0]?.before ? 'them' : 'this chat'}
            </p>
          )}
          {thread.loading && all.length === 0 && <div className="animate-[chatFade_200ms_ease-out_500ms_both]"><Chip>Loading…</Chip></div>}
          {!thread.loading && all.length === 0 && !thread.error && <Chip>No messages yet. Write the first one.</Chip>}
          {items.map((item) => {
            if (item.type === 'day') return <Chip key={item.id}>{item.label}</Chip>;
            if (item.type === 'locked') return <Chip key={item.id}><Lock className="mr-1 inline h-3 w-3 align-[-1px]" aria-hidden="true" />End-to-end encrypted from here on</Chip>;
            const m = item.message;
            const own = m.sender_id === self.id;
            const call = item.type === 'event' ? callOf(m.body) : null;
            if (call) return <CallCard key={item.id} id={m.id} call={call} own={own} by={named && !own ? m.sender_name : null} at={m.created_at} onCall={chat.kind !== 'room' && chat.people <= 32 && canWrite ? () => void beginCall(chat.key, { name: chat.name, title: chat.kind === 'direct' ? chat.title : null }, call.video) : undefined} />;
            const meeting = item.type === 'event' ? meetingOf(m.body) : null;
            if (meeting) return <MeetingLine key={item.id} id={m.id} meeting={meeting} by={own ? 'You' : m.sender_name} />;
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
                onOpenMedia={setMedia}
                onQuote={() => setGoal(m.reply_to_id)}
                userId={self.id}
                starred={thread.starred.includes(m.id)}
                pinned={thread.pins.some((p) => p.id === m.id)}
                marked={marked === m.id || found === m.id}
                onReactions={() => setDialog({ kind: 'reactions', message: m })}
                onVote={keysReady ? (choices) => void thread.mark(m, { kind: 'vote', choices }) : undefined}
                onVotes={() => setDialog({ kind: 'votes', message: m })}
                onMessage={canStart ? (id) => void startDirectChat(id).then(onOpenChat, () => undefined) : undefined}
              />
            );
          })}
          {changed.length > 0 && <Chip>{changed.join(', ')} got new chat keys, from a new device or a fresh start. If you did not expect this, ask them.</Chip>}
          {!named && !chat.gone && keys && !keys.ready.includes(chat.other_id ?? '') && <Chip>{chat.name} has not opened the workspace since chats are encrypted. Your messages open for them after that.</Chip>}
          </div></div>
        </div>
        {away && lastId && (
          <button type="button" onClick={toEnd} aria-label="To the newest message" className="absolute bottom-4 right-4 grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-white text-zinc-700 shadow-md hover:text-black"><ArrowDown className="h-5 w-5" aria-hidden="true" /></button>
        )}
      </div>

      {thread.error && <p role="alert" className="shrink-0 bg-red-50 px-4 py-2 text-[13px] text-red-700">{thread.error}</p>}
      {chat.gone ? (
        <p className="shrink-0 border-t border-zinc-200 bg-white px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-center text-[13px] text-zinc-700">{chat.name} is no longer in the company and gets no messages.</p>
      ) : !keysReady ? (
        <KeysClosed />
      ) : !canWrite ? (
        <p className="shrink-0 border-t border-zinc-200 bg-white px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-center text-[13px] text-zinc-700">Only admins write in this group.</p>
      ) : (
        <Composer draft={editing ? editText : draft} onDraft={editing ? setEditText : onDraft} replyTo={editing ? null : replyTo} onCancelReply={() => setReplyTo(null)} editing={editing} onCancelEdit={() => setEditing(null)}
          staged={staged} people={others} onTyping={() => typed(chat.key, chat.people)} onTool={(kind) => setDialog({ kind })} onSend={send} />
      )}

      {media && <MediaViewer items={gallery} openId={media} onClose={() => setMedia(null)} />}
      {menu && chosen && (
        <MessageMenu
          at={menu.at}
          onClose={closeMenu}
          mine={chosen.reactions?.find((r) => r.by.includes(self.id))?.emoji}
          onReact={keysReady && !chat.gone ? (emoji) => void thread.react(chosen, emoji) : undefined}
          onReply={canWrite ? () => { setEditing(null); setReplyTo(chosen); } : undefined}
          onEdit={canWrite && own && chosen.body && !isCard(chosen.extra) && Date.now() - Date.parse(chosen.created_at) < EDIT_MS ? () => { setReplyTo(null); setEditText(chosen.body); setEditing(chosen); } : undefined}
          onCopy={chosen.body ? () => void navigator.clipboard?.writeText(chosen.body).catch(() => undefined) : undefined}
          onForward={keysReady ? () => setDialog({ kind: 'forward', message: chosen }) : undefined}
          pinned={thread.pins.some((p) => p.id === chosen.id)}
          onPin={chat.kind !== 'group' || chat.admin || chat.members_edit ? () => (thread.pins.some((p) => p.id === chosen.id) ? void thread.pin(chosen.id, 0) : setDialog({ kind: 'pin', message: chosen })) : undefined}
          starred={thread.starred.includes(chosen.id)}
          onStar={() => void thread.star(chosen.id, !thread.starred.includes(chosen.id))}
          onInfo={own ? () => setDialog({ kind: 'info', message: chosen }) : undefined}
          onBump={chat.kind === 'room' ? () => void thread.bump(chosen.id) : undefined}
          onHide={() => void thread.hide(chosen.id)}
          onDelete={own || (chat.kind === 'group' && chat.admin) ? () => setDialog({ kind: 'delete', message: chosen }) : undefined}
        />
      )}
      {dialog && (
        <ThreadDialogs
          dialog={dialog}
          people={people}
          self={self}
          chats={chats}
          onClose={() => setDialog(null)}
          onOpenChat={onOpenChat}
          onPin={(id, days) => void thread.pin(id, days)}
          onDelete={(id) => void thread.remove(id)}
          onTakeBack={(m, emoji) => void thread.react(m, emoji)}
          onCard={(text, extra) => {
            atEnd.current = true;
            thread.send(text, null, [], extra);
          }}
          onText={(text) => onDraft(draft.trim() ? `${draft.trimEnd()} ${text}` : text)}
        />
      )}
    </>
  );
};
