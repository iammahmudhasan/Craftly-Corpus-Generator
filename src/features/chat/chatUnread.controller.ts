import { useEffect, useState, useSyncExternalStore } from 'react';
import { isLive, onSignal } from '../../lib/live';
import { startPoll } from '../../lib/poll';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchCanStartChat, fetchUnreadChatCount } from './chat.service';
import { readsWaiting } from './read';

const POLL_LIVE_MS = [90_000, 150_000] as const;
const POLL_ALONE_MS = [45_000, 60_000] as const;

/** One count for the phone bar and the sidebar, read once for both. */
let count = 0;
let stop: (() => void) | null = null;
const listeners = new Set<() => void>();

export function announceUnreadChats(next: number): void {
  if (next === count) return;
  count = next;
  listeners.forEach((l) => l());
}

/** Runs when a push arrived for this device; the address is the page it opens. */
export function onPush(run: (url: string) => void): () => void {
  const onWorker = (e: MessageEvent) => {
    const data = e.data as { type?: string; url?: string } | null;
    if (data?.type === 'craftly-push') run(data.url ?? '');
  };
  navigator.serviceWorker?.addEventListener('message', onWorker);
  return () => navigator.serviceWorker?.removeEventListener('message', onWorker);
}

/** The open list of chats counts for itself and says the number; then nobody else has to ask. */
let listOpen = 0;
export function countByList(): () => void {
  listOpen++;
  return () => void listOpen--;
}

function start(): () => void {
  if (!isSupabaseConfigured) return () => undefined;
  let live = true;
  const poll = startPoll(
    async () => {
      if (listOpen) return;
      const n = Number(await fetchUnreadChatCount()) || 0;
      // What was read here a moment ago the server may not have heard yet; then its number is too high.
      if (live && !listOpen && !(readsWaiting() && n > count)) announceUnreadChats(n);
    },
    { every: () => (isLive() ? POLL_LIVE_MS : POLL_ALONE_MS) }
  );
  // Spread out: a message in a group reaches many pages in the same moment.
  const stops = [onPush(() => poll.soon(300)), onSignal('chat', () => poll.soon(200 + Math.random() * 1_300)), onSignal('back', () => poll.soon(Math.random() * 3_000))];
  return () => {
    live = false;
    poll.stop();
    stops.forEach((end) => end());
    count = 0;
  };
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  stop ??= start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stop?.();
      stop = null;
    }
  };
};

/** How many chats have something new. */
export const useUnreadChatCount = (): number => useSyncExternalStore(subscribe, () => count);

/** Whether this person may write to somebody first. */
export function useCanStartChat(): boolean {
  const [can, setCan] = useState(false);
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let live = true;
    fetchCanStartChat().then((v) => live && setCan(v === true), () => undefined);
    return () => {
      live = false;
    };
  }, []);
  return can;
}
