import { useEffect, useState, useSyncExternalStore } from 'react';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchCanStartChat, fetchUnreadChatCount } from './chat.service';

const POLL_MS = 45_000;

/** One count for the phone bar and the sidebar, read once for both. */
let count = 0;
let stop: (() => void) | null = null;
const listeners = new Set<() => void>();

export function announceUnreadChats(next: number): void {
  if (next === count) return;
  count = next;
  listeners.forEach((l) => l());
}

/** Runs when a push arrived or the page comes back to the front. */
export function onChatSignal(run: () => void): () => void {
  const onVisible = () => document.visibilityState === 'visible' && run();
  const onWorker = (e: MessageEvent) => (e.data as { type?: string } | null)?.type === 'craftly-push' && run();
  document.addEventListener('visibilitychange', onVisible);
  navigator.serviceWorker?.addEventListener('message', onWorker);
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    navigator.serviceWorker?.removeEventListener('message', onWorker);
  };
}

function start(): () => void {
  if (!isSupabaseConfigured) return () => undefined;
  let live = true;
  const refresh = () => {
    if (document.visibilityState === 'visible') fetchUnreadChatCount().then((n) => live && announceUnreadChats(Number(n) || 0), () => undefined);
  };
  // Spread out, so pages opened together do not all ask in the same second.
  const timer = window.setInterval(refresh, POLL_MS + Math.round(Math.random() * 15_000));
  const stopSignal = onChatSignal(refresh);
  refresh();
  return () => {
    live = false;
    window.clearInterval(timer);
    stopSignal();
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
