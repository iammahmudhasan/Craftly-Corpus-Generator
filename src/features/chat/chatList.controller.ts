import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CHAT_CACHE_PREFIX, mapChatUnits, readUnitChatCache, type ChatUnitRow } from '../../lib/workspaceChat';
import { isLive, onSignal } from '../../lib/live';
import { startPoll } from '../../lib/poll';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchChatList, fetchMyChatUnits } from './chat.service';
import { useUnlocked } from './chatKeys.controller';
import { openFirst, peek, type LockedRow } from './crypto/keyring';
import { announceUnreadChats, countByList, onPush } from './chatUnread.controller';
import { readMark } from './crypto/extra';
import { forgetRead, hasRead, noteRead, readHere, useReads } from './read';
import { closedText, inShort, stillNew, toChatEntries } from './chat.model';
import type { ChatListAnswer } from './chat.types';

const POLL_LIVE_MS = [40_000, 60_000] as const;
const POLL_ALONE_MS = [9_000, 12_000] as const;
const WARM_CHATS = 8;
/** Cleared with the messages when somebody signs out (userScopedCaches). */
const LIST_CACHE_KEY = `${CHAT_CACHE_PREFIX}list`;

interface ListData {
  /** When it was asked for, to know what the server had not heard yet. */
  askedAt: number;
  answer: ChatListAnswer;
  units: ChatUnitRow[];
}

function readCache(): ListData | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(LIST_CACHE_KEY) ?? 'null') as ListData | null;
    return parsed && Array.isArray(parsed.answer?.chats) && Array.isArray(parsed.units) ? { ...parsed, askedAt: parsed.askedAt ?? 0 } : null;
  } catch {
    return null;
  }
}

const lastRowsOf = (answer?: ChatListAnswer): LockedRow[] =>
  (answer?.chats ?? []).flatMap((c) => (c.last?.id && !c.last.event && !c.last.deleted ? [{ id: c.last.id, unit_key: c.key, sender_id: c.last.sender_id, body: c.last.body }, ...(c.last.edit ? [{ id: c.last.edit.note, unit_key: c.key, sender_id: c.last.sender_id, body: c.last.edit.body }] : [])] : []));

/** All chats of this person, newest first, kept current while the Chat page is open. */
export function useChatList(userId: string, openKey: string | null) {
  const [data, setData] = useState<ListData | null>(readCache);
  const [failed, setFailed] = useState(false);
  const unitsRef = useRef<ChatUnitRow[] | null>(null);
  const turn = useRef(0);

  /** False when the server did not answer. */
  const reload = useCallback(async (): Promise<boolean> => {
    if (!isSupabaseConfigured) return true;
    const mine = ++turn.current;
    try {
      const askedAt = Date.now();
      const answer = await fetchChatList();
      const rooms = answer.chats.filter((c) => c.kind === 'room');
      // The people of the rooms change rarely; read them again only when a room is new.
      if (!unitsRef.current || rooms.some((r) => !unitsRef.current?.some((u) => u.unit_key === r.key))) unitsRef.current = await fetchMyChatUnits();
      if (mine !== turn.current) return true;
      const next = { answer, units: unitsRef.current, askedAt };
      await openFirst(lastRowsOf(answer));
      if (mine !== turn.current) return true;
      setData(next);
      setFailed(false);
      try {
        window.localStorage.setItem(LIST_CACHE_KEY, JSON.stringify(next));
      } catch {
        // Storage is full or closed: the list is read again next time.
      }
      return true;
    } catch {
      if (mine === turn.current) setFailed(true);
      return false;
    }
  }, []);

  useEffect(() => {
    const poll = startPoll(reload, { every: () => (isLive() ? POLL_LIVE_MS : POLL_ALONE_MS) });
    const stops = [countByList(), onPush(() => poll.soon(200)), onSignal('chat', () => poll.soon(Math.random() * 400)), onSignal('back', () => poll.soon(Math.random() * 1_000))];
    return () => {
      turn.current++;
      poll.stop();
      stops.forEach((end) => end());
    };
  }, [reload]);

  const lastRows = useMemo(() => lastRowsOf(data?.answer), [data]);
  // The chats somebody will most likely open next are opened now, so they stand there at the first tap.
  const ready = data !== null;
  useEffect(() => {
    if (!ready || !data) return;
    let live = true;
    const timer = window.setTimeout(async () => {
      for (const c of data.answer.chats.slice(0, WARM_CHATS)) if (live) await openFirst(readUnitChatCache(c.key));
    }, 300);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [ready]);
  const unlocked = useUnlocked(lastRows);
  const reads = useReads();
  const chats = useMemo(() => {
    const entries = data ? toChatEntries(data.answer.chats, mapChatUnits(data.units, userId)) : [];
    const lines = new Map(lastRows.map((row) => [row.id, peek(row)]));
    for (const c of entries) {
      if (!c.last?.id || !lines.has(c.last.id)) continue;
      const reading = lines.get(c.last.id);
      const edit = c.last.edit && lines.get(c.last.edit.note);
      const changed = edit?.state === 'open' ? readMark(edit.text, c.last.id, 'edit') : null;
      c.last = { ...c.last, body: reading?.state === 'open' ? inShort(changed?.kind === 'edit' ? changed.text : reading.text, reading.files, reading.extra).slice(0, 160) : closedText(reading?.state ?? 'opening') };
    }
    // What is on the screen is read, also before the server has heard of it.
    return entries.map((c) => ({ ...c, ...(c.key === openKey ? { unread: 0, marked: false } : stillNew(c, readHere(c.key), data?.askedAt ?? 0)) }));
  }, [data, userId, openKey, lastRows, unlocked, reads]);
  // Marked as unread by hand, or read here without the server knowing: opening the chat says it again. Marking the open chat stays.
  const open = data?.answer.chats.find((c) => c.key === openKey);
  const left = open ? stillNew(open, readHere(open.key), data?.askedAt ?? 0) : null;
  const again = left !== null && open !== undefined && (left.marked || (left.unread > 0 && hasRead(open.key, open.at)));
  useEffect(() => {
    if (!again || !openKey) return;
    forgetRead(openKey);
    noteRead(openKey, open?.at ?? null);
  }, [openKey, ready]);
  const waiting = chats.filter((c) => (c.unread > 0 || c.marked) && !c.archived).length;
  useEffect(() => {
    if (ready) announceUnreadChats(waiting);
  }, [ready, waiting]);

  return { chats, canStart: data?.answer.can_start ?? false, loading: !data && !failed, failed: !data && failed, reload };
}
