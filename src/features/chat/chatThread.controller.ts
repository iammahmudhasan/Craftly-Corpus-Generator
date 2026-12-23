import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { applyUnitChatRealtimeEvent, readUnitChatCache, writeUnitChatCache, type UnitChatMessage } from '../../lib/workspaceChat';
import { isLive, onSignal } from '../../lib/live';
import { startPoll } from '../../lib/poll';
import { isSupabaseConfigured } from '../../lib/supabase';
import { inShort, markRow, mergeLatest, seenByMessage, toShown } from './chat.model';
import { useUnlocked } from './chatKeys.controller';
import { closedRows, helpWaiting, openFirst, peek } from './crypto/keyring';
import type { MarkValue, MessageExtra } from './crypto/extra';
import type { ReadyFile } from './files/prepare';
import { useMarks } from './marks.controller';
import { useOutbox } from './outbox.controller';
import { noteRead } from './read';
import { stoppedTyping } from './typing';
import { bumpUnitChatMessage, CHAT_PAGE, deleteChatMessage, fetchLatestMessages, fetchMessagesById, fetchUnitChatMessages, fetchUnitChatState, pinChatMessage, setChatOwn, subscribeRoom } from './chat.service';
import { onPush } from './chatUnread.controller';
import type { ChatState, ShownMessage } from './chat.types';

/** An open chat asks for changes this often: rarely with a live connection, quickly without one. */
const POLL_LIVE_MS = [45_000, 60_000] as const;
const POLL_ALONE_MS = [5_000, 8_000] as const;
const SEEN_WATCH_MS = 600_000;

export interface ChatSelf {
  id: string;
  name: string;
  title: string;
  avatarUrl: string | null;
}

const isVisible = () => document.visibilityState === 'visible';
const onVisibility = (run: () => void) => {
  document.addEventListener('visibilitychange', run);
  return () => document.removeEventListener('visibilitychange', run);
};

const NONE: string[] = [];
const NO_STATE: ChatState = { marker: '', seen: {} };

/** The open chat. The page gives it a `key` of the chat, so it starts fresh for each one. */
export function useChatThread(chatKey: string, self: ChatSelf, onChanged: () => void) {
  const [kept] = useState(() => readUnitChatCache(chatKey));
  // Those that still have to be opened are shown a moment later, already open.
  const [messages, setMessages] = useState<UnitChatMessage[]>(() => (closedRows(kept).length ? [] : kept));
  const [state, setState] = useState<ChatState>(NO_STATE);
  /** Pinned messages from before the ones that are loaded. */
  const [far, setFar] = useState<UnitChatMessage[]>([]);
  const [loading, setLoading] = useState(messages.length === 0);
  const [earlier, setEarlier] = useState<'none' | 'more' | 'loading'>('none');
  const [error, setError] = useState<string | null>(null);
  const [fetched, setFetched] = useState(false);
  const userId = self.id;
  const changedRef = useRef(onChanged);
  changedRef.current = onChanged;

  const change = useCallback(
    (update: (current: UnitChatMessage[]) => UnitChatMessage[]) =>
      setMessages((current) => {
        const next = update(current);
        writeUnitChatCache(chatKey, next);
        return next;
      }),
    [chatKey]
  );
  const { marks, load: loadMarks, apply: applyMark, put: putMark } = useMarks(chatKey, userId);
  const unlocked = useUnlocked(messages);
  const unlockedMarks = useUnlocked(useMemo(() => marks.filter((m) => m.body).map(markRow), [marks]));
  const farOpen = useUnlocked(far);
  const shown = useMemo(() => {
    const hidden = new Set(state.hidden);
    const now = new Date().toISOString();
    return toShown(messages.filter((m) => !hidden.has(m.id) && (!m.expires_at || new Date(m.expires_at).toISOString() > now)), peek, marks);
  }, [messages, marks, state.hidden, unlocked, unlockedMarks]);
  const pins = useMemo(() => {
    const found = new Map([...toShown(far, peek, marks), ...shown].map((m) => [m.id, m]));
    return (state.pins ?? []).flatMap((id) => found.get(id) ?? []).filter((m) => !m.deleted_at);
  }, [far, shown, marks, state.pins, farOpen, unlockedMarks]);
  const have = useRef(messages);
  have.current = messages;
  const oldest = useRef<string | null>(null);
  oldest.current = messages[0]?.created_at ?? null;
  /** What came while this page is open; an older answer of the server does not take it away. */
  const arrived = useRef(new Set<string>());
  const applyRow = useCallback(
    (row: UnitChatMessage) => {
      arrived.current.add(row.id);
      change((m) => applyUnitChatRealtimeEvent(m, { eventType: 'UPDATE', newRow: row }, chatKey));
    },
    [change, chatKey]
  );
  const { outbox, put, retry, discard } = useOutbox(chatKey, (row) => {
    applyRow(row);
    changedRef.current();
  });

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    let live = false;
    // Rows are opened before they are shown, and shown in the order they came.
    let line: Promise<void> = Promise.resolve();
    const inTurn = (rows: UnitChatMessage[], run: () => void) => {
      const open = openFirst(rows);
      line = line.then(() => open).then(() => {
        if (!cancelled) run();
      });
      return line;
    };
    let first = true;
    if (closedRows(kept).length)
      void openFirst(kept).then(() => {
        if (cancelled || !first) return;
        setMessages((now) => mergeLatest(now, kept, arrived.current));
        setLoading(false);
      });
    /** `withMarks`: also the reactions, changed texts and votes. */
    const load = async (withMarks: boolean) => {
      const marksToo = withMarks || first;
      const rows = await fetchLatestMessages(chatKey, have.current.length ? have.current : kept).catch(() => null);
      if (cancelled) return;
      if (!rows) {
        setLoading(false);
        if (first) setError('The messages could not be loaded. Check your connection.');
        return;
      }
      setError(null);
      await inTurn(rows, () => {
        if (first) setEarlier(rows.length === CHAT_PAGE ? 'more' : 'none');
        const fresh = first;
        first = false;
        change((shown) => mergeLatest(fresh ? shown.filter((m) => arrived.current.has(m.id)) : shown, rows, arrived.current));
        setLoading(false);
      });
      if (cancelled) return;
      setFetched(true);
      if (marksToo && rows.length) void loadMarks(oldest.current && oldest.current < rows[0].created_at ? oldest.current : rows[0].created_at);
    };
    void load(true);

    // Messages sent while the phone slept, or while the live line was down, are found here.
    let marker: string | null = null;
    const poll = startPoll(
      async () => {
        const next = await fetchUnitChatState(chatKey);
        if (!next || cancelled) return next !== null;
        setState(next);
        const before = marker;
        marker = next.marker;
        const missed = !first && next.last && !have.current.some((m) => m.id === next.last);
        if (missed || (before !== null && before !== marker)) void load(true);
        if (!live) void helpWaiting().catch(() => undefined);
        return true;
      },
      { every: () => (live ? POLL_LIVE_MS : POLL_ALONE_MS) }
    );
    const leave = subscribeRoom({
      unitKey: chatKey,
      onRow: (row, isNew) => {
        void inTurn([row], () => {
          if (isNew) arrived.current.add(row.id);
          change((m) => applyUnitChatRealtimeEvent(m, { eventType: 'UPDATE', newRow: row }, chatKey));
        });
        if (isNew && row.sender_id !== userId) stoppedTyping(chatKey, row.sender_id);
      },
      onGone: (ids) => void inTurn([], () => change((m) => m.filter((x) => !ids.includes(x.id)))),
      onMark: applyMark,
      onState: () => poll.soon(100 + Math.random() * 700),
      onLive: (next) => {
        // Something may have come between the first look and the line, or while it was down.
        if (next !== live) poll.soon(next ? 200 : POLL_ALONE_MS[0]);
        live = next;
      },
    });
    // Back on the screen: what is new at once, and the marks when the question after it says that they changed.
    const onVisible = () => document.visibilityState === 'visible' && void load(false);
    document.addEventListener('visibilitychange', onVisible);
    const stops = [
      onPush(() => (live && document.visibilityState === 'visible' ? poll.soon(1_000) : void load(false))),
      onSignal('seen', ({ key }) => key === chatKey && poll.soon(200 + Math.random() * 500)),
    ];
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      stops.forEach((end) => end());
      poll.stop();
      leave();
    };
  }, [chatKey, userId, change, loadMarks, applyMark, kept]);

  // What is on the screen in front of somebody is read (read.ts).
  const visible = useSyncExternalStore(onVisibility, isVisible);
  const newest = [...messages].reverse().find((m) => m.is_event || m.sender_id !== userId);
  const ownNewest = messages.length ? messages[messages.length - 1] : undefined;
  useEffect(() => {
    if (!visible || !isSupabaseConfigured) return;
    if (newest) noteRead(chatKey, newest.created_at);
    else if (fetched) noteRead(chatKey, null);
    if (ownNewest && ownNewest !== newest) noteRead(chatKey, ownNewest.created_at, true);
  }, [visible, fetched, chatKey, newest?.id, ownNewest?.id]);

  // Pins may be older than what is loaded.
  const missing = (state.pins ?? []).filter((id) => ![...messages, ...far].some((m) => m.id === id)).join();
  useEffect(() => {
    if (missing && !loading) fetchMessagesById(missing.split(',')).then((rows) => setFar((f) => [...f, ...rows]), () => undefined);
  }, [missing, loading]);

  const reading = useRef(false);
  /** False when there is nothing earlier. */
  const loadEarlier = async (): Promise<boolean> => {
    const before = oldest.current;
    if (!before || reading.current || earlier === 'none') return false;
    reading.current = true;
    setEarlier('loading');
    const rows = await fetchUnitChatMessages(chatKey, before).catch(() => null);
    if (rows?.length) {
      await openFirst(rows);
      oldest.current = rows[0].created_at;
      setMessages((m) => [...rows.filter((r) => !m.some((x) => x.id === r.id)), ...m]);
      void loadMarks(rows[0].created_at);
    }
    const more = rows === null || rows.length === CHAT_PAGE;
    setEarlier(more ? 'more' : 'none');
    reading.current = false;
    return rows !== null && rows.length > 0;
  };

  const send = (text: string, replyTo: ShownMessage | null, files: ReadyFile[] = [], extra?: MessageExtra) => {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    put({
      id,
      files: files.map((f) => f.note),
      extra,
      unit_key: chatKey,
      unit_title: '',
      sender_id: userId,
      sender_name: self.name,
      sender_avatar_url: self.avatarUrl,
      sender_role_title: self.title,
      body: text,
      reply_to_id: replyTo?.id ?? null,
      reply_preview: replyTo ? inShort(replyTo.body, replyTo.files, replyTo.extra).slice(0, 140) : null,
      bump_count: 0,
      bumped_by: [],
      bumped_at: null,
      created_at: now,
      updated_at: now,
    }, files);
  };

  /** Does something with a message, and says so when it did not work. */
  const act = async (work: () => Promise<unknown>) => {
    try {
      await work();
      const next = await fetchUnitChatState(chatKey).catch(() => null);
      if (next) setState(next);
      setError(null);
      changedRef.current();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      if (oldest.current) void loadMarks(oldest.current);
    }
  };
  const mark = (m: ShownMessage, value: MarkValue) => act(() => putMark(m, value.kind, value));

  const seen = useMemo(() => seenByMessage(messages.filter((m) => m.sender_id === userId && !m.is_event), state.seen), [messages, state.seen, userId]);
  // The live line says when somebody has read it. Without the line the ticks are asked for quickly, for ten minutes.
  const lastOwn = messages.filter((m) => m.sender_id === userId && !m.is_event && !m.deleted_at).pop();
  const waitingSince = lastOwn && !seen[lastOwn.id] ? lastOwn.created_at : null;
  useEffect(() => {
    if (!waitingSince || !isSupabaseConfigured) return;
    let on = true;
    const poll = startPoll(
      async () => {
        if (isLive() || Date.now() - Date.parse(waitingSince) > SEEN_WATCH_MS) return;
        const next = await fetchUnitChatState(chatKey);
        if (next && on) setState(next);
        return next !== null;
      },
      { every: () => [4_000, 5_000], now: false }
    );
    return () => {
      on = false;
      poll.stop();
    };
  }, [waitingSince, chatKey]);

  return {
    messages: shown,
    outbox: outbox.filter((o) => !messages.some((m) => m.id === o.id)),
    seen,
    loading,
    earlier,
    error,
    loadEarlier,
    send,
    retry,
    discard,
    pins,
    starred: state.starred ?? NONE,
    bump: (id: string) => act(async () => applyRow(await bumpUnitChatMessage(id))),
    remove: (id: string) => act(async () => applyRow(await deleteChatMessage(id))),
    mark,
    /** The same emoji again takes it back. */
    react: (m: ShownMessage, emoji: string) => (m.reactions?.some((r) => r.emoji === emoji && r.by.includes(userId)) ? act(() => putMark(m, 'react', null)) : mark(m, { kind: 'react', emoji })),
    pin: (id: string, days: number) => act(() => pinChatMessage(id, days)),
    star: (id: string, starred: boolean) => act(() => setChatOwn(id, { starred })),
    hide: (id: string) => act(() => setChatOwn(id, { hidden: true })),
  };
}
