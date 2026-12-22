import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applyUnitChatRealtimeEvent, readUnitChatCache, writeUnitChatCache, type UnitChatMessage } from '../../lib/workspaceChat';
import { startChangePoller } from '../../lib/changePoller';
import { isSupabaseConfigured } from '../../lib/supabase';
import { inShort, mergeLatest, seenByMessage, toShown } from './chat.model';
import { useUnlocked } from './chatKeys.controller';
import { helpWaiting, lockText, peek } from './crypto/keyring';
import { sendFiles, type ReadyFile } from './files/prepare';
import { bumpUnitChatMessage, deleteChatMessage, fetchUnitChatMessages, fetchUnitChatState, insertUnitChatMessage, markUnitChatSeen, subscribeUnitChatRealtime } from './chat.service';
import { onChatSignal } from './chatUnread.controller';
import type { FileNote } from './crypto/files';
import type { OutgoingMessage, ShownMessage } from './chat.types';

/** An open chat asks for changes this often: rarely with a live connection, quickly without one. */
const POLL_LIVE_MS: [number, number] = [20_000, 30_000];
const POLL_ALONE_MS: [number, number] = [5_000, 8_000];
/** "Seen" is reported at most this often, however fast messages arrive. */
const SEEN_EVERY_MS = 4_000;
const SEEN_WATCH_MS = 600_000;
const PAGE = 200;

export interface ChatSelf {
  id: string;
  name: string;
  title: string;
  avatarUrl: string | null;
}

/** The open chat. The page gives it a `key` of the chat, so it starts fresh for each one. */
export function useChatThread(chatKey: string, self: ChatSelf, onChanged: () => void) {
  const [messages, setMessages] = useState<UnitChatMessage[]>(() => readUnitChatCache(chatKey));
  const [outbox, setOutbox] = useState<OutgoingMessage[]>([]);
  /** Files of messages that are still leaving; a second try does not send them again. */
  const leaving = useRef(new Map<string, { files: ReadyFile[]; stop: AbortController; sent?: FileNote[] }>());
  const [seenCounts, setSeenCounts] = useState<Record<string, number>>({});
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
  const unlocked = useUnlocked(messages);
  const shown = useMemo(() => toShown(messages, peek), [messages, unlocked]);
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
    };
    void load();

    const unsubscribe = subscribeUnitChatRealtime({
      unitKey: chatKey,
      onDelta: (eventType, newRow, oldRow) => {
        change((m) => applyUnitChatRealtimeEvent(m, { eventType, newRow, oldRow }, chatKey));
        if (eventType === 'INSERT' && newRow && newRow.sender_id !== userId) reportSeen();
      },
      onLive: (next) => {
        live = next;
      },
    });
    // Messages sent while the phone slept, or while the live connection was down, arrive here.
    const stopPoller = startChangePoller({
      readMarker: async () => {
        const state = await fetchUnitChatState(chatKey);
        if (state && !cancelled) setSeenCounts(state.seen);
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
  }, [chatKey, userId, change]);

  const loadEarlier = async () => {
    if (earlier !== 'more' || !messages.length) return;
    setEarlier('loading');
    const rows = await fetchUnitChatMessages(chatKey, messages[0].created_at).catch(() => null);
    if (rows) setMessages((m) => [...rows.filter((r) => !m.some((x) => x.id === r.id)), ...m]);
    setEarlier(rows && rows.length < PAGE ? 'none' : 'more');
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
      let saved: UnitChatMessage;
      for (let turn = 0; ; turn++) {
        try {
          saved = await insertUnitChatMessage({ ...message, body: await lockText(chatKey, message.id, message.body, message.reply_to_id, notes, turn > 0) }, notes.map((n) => n.id));
          break;
        } catch (err) {
          // Somebody changed the key in between: lock it again with the new one.
          if ((err as { code?: string }).code !== 'CH001' || turn === 3) throw err;
        }
      }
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

  const send = (text: string, replyTo: ShownMessage | null, files: ReadyFile[] = []) => {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    if (files.length) leaving.current.set(id, { files, stop: new AbortController() });
    void deliver({
      id,
      files: files.map((f) => f.note),
      unit_key: chatKey,
      unit_title: '',
      sender_id: userId,
      sender_name: self.name,
      sender_avatar_url: self.avatarUrl,
      sender_role_title: self.title,
      body: text,
      reply_to_id: replyTo?.id ?? null,
      reply_preview: replyTo ? inShort(replyTo.body, replyTo.files).slice(0, 140) : null,
      bump_count: 0,
      bumped_by: [],
      bumped_at: null,
      created_at: now,
      updated_at: now,
    });
  };

  const act = async (work: Promise<UnitChatMessage>) => {
    try {
      applyRow(await work);
      setError(null);
      changedRef.current();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const seen = useMemo(() => seenByMessage(messages.filter((m) => m.sender_id === userId && !m.is_event), seenCounts), [messages, seenCounts, userId]);
  // Until somebody has seen the last own message, the ticks are asked for quickly, for ten minutes.
  const lastOwn = messages.filter((m) => m.sender_id === userId && !m.is_event && !m.deleted_at).pop();
  const waitingSince = lastOwn && !seen[lastOwn.id] ? lastOwn.created_at : null;
  useEffect(() => {
    if (!waitingSince || !isSupabaseConfigured) return;
    let on = true;
    const timer = setInterval(async () => {
      if (document.visibilityState !== 'visible' || Date.now() - Date.parse(waitingSince) > SEEN_WATCH_MS) return;
      const state = await fetchUnitChatState(chatKey).catch(() => null);
      if (state && on) setSeenCounts(state.seen);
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
    bump: (id: string) => act(bumpUnitChatMessage(id)),
    remove: (id: string) => act(deleteChatMessage(id)),
  };
}
