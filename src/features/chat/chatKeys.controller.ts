import { useEffect, useState, useSyncExternalStore } from 'react';
import { isLive, onSignal } from '../../lib/live';
import { startPoll } from '../../lib/poll';
import { isSupabaseConfigured } from '../../lib/supabase';
import { closedRows, helpWaiting, loadRing, onReadable, readableVersion, unlockRows, type LockedRow } from './crypto/keyring';
import { meet } from './crypto/people';
import { keepReading } from './read';
import { keepChatsWarm } from './warm';
import { securityNumber } from './crypto/primitives';
import { currentMe, startKeys, stopKeys, useKeyState, useKeyVersion } from './crypto/session';

/** Somebody who waits for a key is announced on the live line; asking is for what that missed. */
const HELP_LIVE_MS = [240_000, 300_000] as const;
const HELP_ALONE_MS = [60_000, 80_000] as const;
const WAITING_MS = 5_000;
const MISSING_LIVE_MS = [40_000, 60_000] as const;
const MISSING_ALONE_MS = [8_000, 10_000] as const;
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
    const stops = [keepReading(), keepChatsWarm()];
    return () => {
      stops.forEach((end) => end());
      stopKeys();
    };
  }, [userId]);
  useEffect(() => {
    if (!userId || !isSupabaseConfigured) return;
    if (status === 'failed') {
      const again = window.setTimeout(() => void startKeys(userId), 15_000);
      return () => window.clearTimeout(again);
    }
    if (status !== 'ready') return;
    const poll = startPoll(() => helpWaiting(), { every: () => (isLive() ? HELP_LIVE_MS : HELP_ALONE_MS), now: false });
    // Spread out: of many open pages the first one hands the key over, the others find nothing to do.
    poll.soon(1_500 + Math.random() * 8_000);
    let asked: number | undefined;
    const stops = [
      onSignal('back', () => poll.soon(Math.random() * 8_000)),
      onSignal('keys', ({ key }) => {
        // The key of a chat has come, or somebody waits for one.
        if (typeof key === 'string') return void loadRing(key, 0).catch(() => undefined);
        window.clearTimeout(asked);
        asked = window.setTimeout(() => void helpWaiting(0).catch(() => poll.soon(3_000 + Math.random() * 4_000)), 200 + Math.random() * 3_000);
      }),
    ];
    return () => {
      window.clearTimeout(asked);
      poll.stop();
      stops.forEach((end) => end());
    };
  }, [userId, status]);
}

/** Unlocks rows in the background. The number grows whenever more can be read. */
export function useUnlocked(rows: ReadonlyArray<LockedRow & { is_event?: boolean; deleted_at?: string | null }>): number {
  const { status } = useKeyState();
  const version = useKeyVersion();
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (status !== 'ready') return;
    const closed = closedRows(rows);
    if (!closed.length) return;
    let live = true;
    let retry: number | undefined;
    void unlockRows(closed).then((results) => {
      if (live && results.some((r) => r.status === 'rejected' || r.value.state === 'waiting')) retry = window.setTimeout(() => setAgain((n) => n + 1), WAITING_MS);
    });
    return () => {
      live = false;
      window.clearTimeout(retry);
    };
  }, [rows, status, version, again]);
  // Not tied to the effect: whoever opened a row, every place that shows it hears of it.
  return useSyncExternalStore(onReadable, readableVersion);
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
    const poll = startPoll(() => helpWaiting(MISSING_ALONE_MS[0] - 1_000).then(() => setLook((n) => n + 1)), { every: () => (isLive() ? MISSING_LIVE_MS : MISSING_ALONE_MS), now: false });
    const stop = onSignal('keys', () => poll.soon(1_000 + Math.random() * 3_000));
    return () => {
      poll.stop();
      stop();
    };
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
