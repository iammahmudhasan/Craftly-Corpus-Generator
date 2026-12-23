import { useEffect, useState } from 'react';
import { isSupabaseConfigured } from '../../lib/supabase';
import { onChatSignal } from './chatUnread.controller';
import { helpWaiting, loadRing, peek, unlockRow, type LockedRow } from './crypto/keyring';
import { meet } from './crypto/people';
import { securityNumber } from './crypto/primitives';
import { currentMe, startKeys, stopKeys, useKeyState, useKeyVersion } from './crypto/session';

const HELP_MS = 60_000;
const WAITING_MS = 5_000;
const MISSING_MS = 8_000;
/** A changed security number is mentioned in the chat for this long. */
const CHANGED_MS = 14 * 86_400_000;

/**
 * Runs while the workspace is open, on every page: opens the chat keys of this person, or makes them on
 * the first visit, and hands conversation keys to people who wait for one.
 */
export function useChatKeys(userId: string | null): void {
  const { status } = useKeyState();
  useEffect(() => {
    if (!userId || !isSupabaseConfigured) return;
    void startKeys(userId);
    return stopKeys;
  }, [userId]);
  useEffect(() => {
    if (!userId || !isSupabaseConfigured) return;
    if (status === 'failed') {
      const again = window.setTimeout(() => void startKeys(userId), 15_000);
      return () => window.clearTimeout(again);
    }
    if (status !== 'ready') return;
    const help = () => document.visibilityState === 'visible' && void helpWaiting().catch(() => undefined);
    // Spread out: of many open pages the first one hands the key over, the others find nothing to do.
    const first = window.setTimeout(help, 1_500 + Math.random() * 8_000);
    const timer = window.setInterval(help, HELP_MS + Math.random() * 20_000);
    const stopSignal = onChatSignal(help);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      stopSignal();
    };
  }, [userId, status]);
}

/** Unlocks rows in the background. The number grows whenever more of them can be read. */
export function useUnlocked(rows: ReadonlyArray<LockedRow & { is_event?: boolean; deleted_at?: string | null }>): number {
  const { status } = useKeyState();
  const version = useKeyVersion();
  const [turn, setTurn] = useState(0);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (status !== 'ready') return;
    const closed = rows.filter((r) => !r.is_event && !r.deleted_at && !['open', 'refused'].includes(peek(r)?.state ?? ''));
    if (!closed.length) return;
    let live = true;
    let retry: number | undefined;
    void Promise.allSettled(closed.map(unlockRow)).then((results) => {
      if (!live) return;
      setTurn((n) => n + 1);
      if (results.some((r) => r.status === 'rejected' || r.value.state === 'waiting')) retry = window.setTimeout(() => setAgain((n) => n + 1), WAITING_MS);
    });
    return () => {
      live = false;
      window.clearTimeout(retry);
    };
  }, [rows, status, version, again]);
  return turn;
}

export interface PeopleKeys {
  /** Whose keys changed lately. */
  changed: string[];
  /** Everyone who has keys; the others have not opened the workspace since chats are locked. */
  ready: string[];
  /** Somebody has keys of their own but not yet the one of this chat. */
  waiting: boolean;
}

/** What there is to say about the keys of the people in the open chat. */
export function usePeopleKeys(unitKey: string, count: number): PeopleKeys | null {
  const { status } = useKeyState();
  const version = useKeyVersion();
  const [found, setFound] = useState<PeopleKeys | null>(null);
  const [look, setLook] = useState(0);
  useEffect(() => {
    if (status !== 'ready') return;
    let live = true;
    void (async () => {
      const { people, holders, last } = (await loadRing(unitKey)).answer;
      const met = people.length > 300 ? [] : await Promise.all(people.map((p) => meet(p.identity)));
      if (live) setFound({ ready: people.map((p) => p.user_id), waiting: last !== null && people.some((p) => !holders.includes(p.identity)), changed: met.filter((m) => m.person.changedAt && Date.now() - m.person.changedAt < CHANGED_MS).map((m) => m.identity.userId) });
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [unitKey, status, version, look]);
  // Somebody here cannot read yet: look more often until the key is in their hands, not only until they are seen.
  const missing = status === 'ready' && found !== null && (found.ready.length < count || found.waiting);
  useEffect(() => {
    if (!missing) return;
    const timer = window.setInterval(() => document.visibilityState === 'visible' && void helpWaiting(MISSING_MS - 1_000).catch(() => undefined).then(() => setLook((n) => n + 1)), MISSING_MS);
    return () => window.clearInterval(timer);
  }, [missing]);
  return found;
}

/** The number two people compare to be sure nobody is between them. */
export function useSecurityNumber(unitKey: string, otherId: string | null): string[] | null {
  const { status } = useKeyState();
  const [digits, setDigits] = useState<string[] | null>(null);
  useEffect(() => {
    if (status !== 'ready' || !otherId) return;
    let live = true;
    void (async () => {
      const other = (await loadRing(unitKey)).answer.people.find((p) => p.user_id === otherId);
      const me = currentMe();
      if (other && me) {
        const number = await securityNumber(me.keys.publicKeys, (await meet(other.identity)).identity.text);
        if (live) setDigits(number);
      }
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [unitKey, otherId, status]);
  return digits;
}
