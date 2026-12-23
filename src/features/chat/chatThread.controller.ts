import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applyUnitChatRealtimeEvent, readUnitChatCache, writeUnitChatCache, type UnitChatMessage } from '../../lib/workspaceChat';
import { startChangePoller } from '../../lib/changePoller';
import { isSupabaseConfigured } from '../../lib/supabase';
import { inShort, markRow, mergeLatest, seenByMessage, toShown } from './chat.model';
import { useUnlocked } from './chatKeys.controller';
import { helpWaiting, lockText, peek } from './crypto/keyring';
import { withKey } from './crypto/withKey';
import type { MarkValue, MessageExtra } from './crypto/extra';
import { sendFiles, type ReadyFile } from './files/prepare';
import { useMarks } from './marks.controller';
import { stoppedTyping } from './typing';
import { bumpUnitChatMessage, deleteChatMessage, fetchMessagesById, fetchUnitChatMessages, fetchUnitChatState, insertUnitChatMessage, markUnitChatSeen, pinChatMessage, setChatOwn, subscribeUnitChatRealtime } from './chat.service';
import { onChatSignal } from './chatUnread.controller';
import type { FileNote } from './crypto/files';
import type { ChatState, OutgoingMessage, ShownMessage } from './chat.types';

/** An open chat asks for changes this often: rarely with a live connection, quickly without one. */
const POLL_LIVE_MS: [number, number] = [20_000, 30_000];
const POLL_ALONE_MS: [number, number] = [5_000, 8_000];
/** "Seen" is reported at most this often, however fast messages arrive. */
const SEEN_EVERY_MS = 4_000;
const IN_LINE_MS = 12_000;
const SEEN_WATCH_MS = 600_000;
const PAGE = 200;

export interface ChatSelf {
  id: string;
  name: string;
  title: string;
  avatarUrl: string | null;
}

const NONE: string[] = [];
const NO_STATE: ChatState = { marker: '', seen: {} };

/** The open chat. The page gives it a `key` of the chat, so it starts fresh for each one. */
export function useChatThread(chatKey: string, self: ChatSelf, onChanged: () => void) {
  const [messages, setMessages] = useState<UnitChatMessage[]>(() => readUnitChatCache(chatKey));
  const [outbox, setOutbox] = useState<OutgoingMessage[]>([]);
  /** Files of messages that are still leaving; a second try does not send them again. */
  const leaving = useRef(new Map<string, { files: ReadyFile[]; stop: AbortController; sent?: FileNote[] }>());
  const [state, setState] = useState<ChatState>(NO_STATE);
  /** Pinned messages from before the ones that are loaded. */
  const [far, setFar] = useState<UnitChatMessage[]>([]);
  const [loading, setLoading] = useState(messages.length === 0);
  const [earlier, setEarlier] = useState<'none' | 'more' | 'loading'>('none');
  const [error, setError] = useState<string | null>(null);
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
  const oldest = useRef<string | null>(null);
  oldest.current = messages[0]?.created_at ?? null;
  const applyRow = useCallback((row: UnitChatMessage) => change((m) => applyUnitChatRealtimeEvent(m, { eventType: 'UPDATE', newRow: row }, chatKey)), [change, chatKey]);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    let live = false;
    let seenTimer: ReturnType<typeof setTimeout> | null = null;
    let lastSeenAt = 0;
    const reportSeen = () => {
      if (cancelled || seenTimer) return;
      seenTimer = setTimeout(() => {
        seenTimer = null;
        if (document.visibilityState !== 'visible') return;
        lastSeenAt = Date.now();
        markUnitChatSeen(chatKey).then(() => changedRef.current(), () => undefined);
      }, Math.max(0, lastSeenAt + SEEN_EVERY_MS - Date.now()));
    };
    let first = true;
    const load = async () => {
      const rows = await fetchUnitChatMessages(chatKey).catch(() => null);
      if (cancelled) return;
      setLoading(false);
      if (!rows) {
        if (first) setError('The messages could not be loaded. Check your connection.');
        return;
      }
      setError(null);
      if (first) setEarlier(rows.length === PAGE ? 'more' : 'none');
      change((shown) => (first ? rows : mergeLatest(shown, rows)));
      first = false;
      reportSeen();
      if (rows.length) void loadMarks(oldest.current && oldest.current < rows[0].created_at ? oldest.current : rows[0].created_at);
    };
    void load();

    const unsubscribe = subscribeUnitChatRealtime({
      unitKey: chatKey,
      onDelta: (eventType, newRow, oldRow) => {
        change((m) => applyUnitChatRealtimeEvent(m, { eventType, newRow, oldRow }, chatKey));
        if (eventType === 'INSERT' && newRow && newRow.sender_id !== userId) {
          reportSeen();
          stoppedTyping(chatKey, newRow.sender_id);
        }
      },
      onMark: applyMark,
      onLive: (next) => {
        live = next;
      },
    });
    // Messages sent while the phone slept, or while the live connection was down, arrive here.
    const stopPoller = startChangePoller({
      readMarker: async () => {
        const state = await fetchUnitChatState(chatKey);
        if (state && !cancelled) setState(state);
        void helpWaiting().catch(() => undefined);
        return state?.marker ?? null;
      },
      onChange: () => void load(),
      minIntervalMs: POLL_LIVE_MS[0],
      maxIntervalMs: POLL_LIVE_MS[1],
      delayRange: () => (live ? POLL_LIVE_MS : POLL_ALONE_MS),
    });
    const stopSignal = onChatSignal(() => void load());
    return () => {
      cancelled = true;
      if (seenTimer) clearTimeout(seenTimer);
      stopPoller();
      stopSignal();
      unsubscribe();
    };
  }, [chatKey, userId, change, loadMarks, applyMark]);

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
      oldest.current = rows[0].created_at;
      setMessages((m) => [...rows.filter((r) => !m.some((x) => x.id === r.id)), ...m]);
      void loadMarks(rows[0].created_at);
    }
    const more = rows === null || rows.length === PAGE;
    setEarlier(more ? 'more' : 'none');
    reading.current = false;
    return rows !== null && rows.length > 0;
  };

  // On a slow network the second message must not overtake the first. One that hangs holds the others up only so long.
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const inLine = <T,>(work: () => Promise<T>): Promise<T> => {
    const before = line.current;
    const turn = Promise.race([before.catch(() => undefined), new Promise((go) => setTimeout(go, IN_LINE_MS))]).then(work);
    line.current = turn;
    return turn;
  };
  const deliver = async (message: OutgoingMessage) => {
    setOutbox((o) => [...o.filter((m) => m.id !== message.id), { ...message, failed: undefined }]);
    const load = leaving.current.get(message.id);
    try {
      if (load && !load.sent) {
        if (load.stop.signal.aborted) load.stop = new AbortController();
        load.sent = await sendFiles(chatKey, load.files, (progress) => setOutbox((o) => o.map((m) => (m.id === message.id ? { ...m, progress } : m))), load.stop.signal);
      }
      const notes = load?.sent ?? [];
      const mentions = message.extra?.mentions?.map((m) => m.id) ?? [];
      const saved = await inLine(() => withKey(async (fresh) =>
        insertUnitChatMessage({ ...message, body: await lockText(chatKey, message.id, message.body, message.reply_to_id, notes, fresh, message.extra) }, notes.map((n) => n.id), mentions)
      ));
      applyRow(saved);
      leaving.current.delete(message.id);
      setOutbox((o) => o.filter((m) => m.id !== message.id));
      changedRef.current();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (load && (err as { code?: string }).code === 'CH002') load.sent = undefined;
      const failed = err instanceof Error ? err.message : 'Not sent';
      setOutbox((o) => o.map((m) => (m.id === message.id ? { ...m, failed } : m)));
    }
  };

  const send = (text: string, replyTo: ShownMessage | null, files: ReadyFile[] = [], extra?: MessageExtra) => {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    if (files.length) leaving.current.set(id, { files, stop: new AbortController() });
    void deliver({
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
    });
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
  // Until somebody has seen the last own message, the ticks are asked for quickly, for ten minutes.
  const lastOwn = messages.filter((m) => m.sender_id === userId && !m.is_event && !m.deleted_at).pop();
  const waitingSince = lastOwn && !seen[lastOwn.id] ? lastOwn.created_at : null;
  useEffect(() => {
    if (!waitingSince || !isSupabaseConfigured) return;
    let on = true;
    const timer = setInterval(async () => {
      if (document.visibilityState !== 'visible' || Date.now() - Date.parse(waitingSince) > SEEN_WATCH_MS) return;
      const state = await fetchUnitChatState(chatKey).catch(() => null);
      if (state && on) setState(state);
    }, 4_000);
    return () => {
      on = false;
      clearInterval(timer);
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
    retry: (message: OutgoingMessage) => void deliver(message),
    discard: (id: string) => {
      leaving.current.get(id)?.stop.abort();
      leaving.current.delete(id);
      setOutbox((o) => o.filter((m) => m.id !== id));
    },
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
