import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CHAT_CACHE_PREFIX, mapChatUnits, readUnitChatCache, type ChatUnitRow } from '../../lib/workspaceChat';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchChatList, fetchMyChatUnits } from './chat.service';
import { useUnlocked } from './chatKeys.controller';
import { openFirst, peek, type LockedRow } from './crypto/keyring';
import { announceUnreadChats, onChatSignal } from './chatUnread.controller';
import { readMark } from './crypto/extra';
import { closedText, inShort, toChatEntries } from './chat.model';
import type { ChatListAnswer } from './chat.types';

const POLL_MS = 9_000;
const WARM_CHATS = 8;
/** Cleared with the messages when somebody signs out (userScopedCaches). */
const LIST_CACHE_KEY = `${CHAT_CACHE_PREFIX}list`;

interface ListData {
  answer: ChatListAnswer;
  units: ChatUnitRow[];
}

function readCache(): ListData | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(LIST_CACHE_KEY) ?? 'null') as ListData | null;
    return parsed && Array.isArray(parsed.answer?.chats) && Array.isArray(parsed.units) ? parsed : null;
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
  const openRef = useRef(openKey);
  openRef.current = openKey;
  const turn = useRef(0);

  const reload = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    const mine = ++turn.current;
    try {
      const answer = await fetchChatList();
      const rooms = answer.chats.filter((c) => c.kind === 'room');
      // The people of the rooms change rarely; read them again only when a room is new.
      if (!unitsRef.current || rooms.some((r) => !unitsRef.current?.some((u) => u.unit_key === r.key))) unitsRef.current = await fetchMyChatUnits();
      if (mine !== turn.current) return;
      const next = { answer, units: unitsRef.current };
      await openFirst(lastRowsOf(answer));
      if (mine !== turn.current) return;
      setData(next);
      setFailed(false);
      const reading = document.visibilityState === 'visible' ? openRef.current : null;
      announceUnreadChats(answer.chats.filter((c) => (c.unread > 0 || c.marked) && !c.archived && c.key !== reading).length);
      try {
        window.localStorage.setItem(LIST_CACHE_KEY, JSON.stringify(next));
      } catch {
        // Storage is full or closed: the list is read again next time.
      }
    } catch {
      if (mine === turn.current) setFailed(true);
    }
  }, []);

  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => document.visibilityState === 'visible' && void reload(), POLL_MS + Math.round(Math.random() * 3_000));
    const stopSignal = onChatSignal(() => void reload());
    return () => {
      turn.current++;
      window.clearInterval(timer);
      stopSignal();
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
    return entries.map((c) => (c.key === openKey ? { ...c, unread: 0, marked: false } : c));
  }, [data, userId, openKey, lastRows, unlocked]);

  return { chats, canStart: data?.answer.can_start ?? false, loading: !data && !failed, failed: !data && failed, reload };
}
