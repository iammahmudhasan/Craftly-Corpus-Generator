import { useCallback, useEffect, useState } from 'react';
import { isLive, onSignal } from '../../lib/live';
import { startPoll } from '../../lib/poll';
import { fetchInboxItems, fetchUnreadCount, markAllInboxRead, setAppIconBadge } from './notificationInbox.service';
import type { InboxItem } from './notificationInbox.model';

/** Fired when the count may have changed, so the phone bell and the sidebar bell agree. */
export const INBOX_EVENT = 'craftly:notification-inbox';
const POLL_LIVE_MS = [180_000, 240_000] as const;
const POLL_ALONE_MS = [60_000, 80_000] as const;

let lastCount = 0;

function announce(count: number) {
  lastCount = count;
  setAppIconBadge(count);
  window.dispatchEvent(new CustomEvent(INBOX_EVENT, { detail: count }));
}

async function refreshCount() {
  const count = await fetchUnreadCount();
  if (count !== null) announce(count);
  return count !== null;
}

/**
 * Unread server notifications for the bell. Refreshes on load, when the live line or a push says there is
 * a new one, when the tab comes back, and now and then in case none of these came through.
 */
export function useUnreadNotificationCount(enabled: boolean): number {
  const [count, setCount] = useState(lastCount);
  useEffect(() => {
    if (!enabled) return;
    const onEvent = (e: Event) => setCount(Number((e as CustomEvent).detail) || 0);
    const poll = startPoll(refreshCount, { every: () => (isLive() ? POLL_LIVE_MS : POLL_ALONE_MS) });
    const onWorker = (e: MessageEvent) => {
      if ((e.data as { type?: string } | null)?.type === 'craftly-push') poll.soon(200);
    };
    window.addEventListener(INBOX_EVENT, onEvent);
    navigator.serviceWorker?.addEventListener('message', onWorker);
    // Spread out: a notice to everybody reaches all pages in the same moment.
    const stops = [onSignal('inbox', () => poll.soon(200 + Math.random() * 2_000)), onSignal('back', () => poll.soon(Math.random() * 5_000))];
    return () => {
      window.removeEventListener(INBOX_EVENT, onEvent);
      navigator.serviceWorker?.removeEventListener('message', onWorker);
      poll.stop();
      stops.forEach((end) => end());
    };
  }, [enabled]);
  return enabled ? count : 0;
}

/**
 * The Notifications page: loads the inbox, then marks everything read, which clears the
 * bell. Items stay bold for this visit so the reader can still see what was new.
 */
export function useNotificationInbox(): { items: InboxItem[]; newIds: Set<number>; loading: boolean } {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [newIds, setNewIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    const list = await fetchInboxItems();
    setItems(list);
    const unread = list.filter((i) => !i.readAt).map((i) => i.id);
    if (unread.length) setNewIds((prev) => new Set([...prev, ...unread]));
    setLoading(false);
    if (unread.length || lastCount > 0) {
      if (await markAllInboxRead()) announce(0);
    }
  }, []);
  useEffect(() => {
    void load();
    const onWorker = (e: MessageEvent) => {
      if ((e.data as { type?: string } | null)?.type === 'craftly-push') void load();
    };
    navigator.serviceWorker?.addEventListener('message', onWorker);
    return () => navigator.serviceWorker?.removeEventListener('message', onWorker);
  }, [load]);
  return { items, newIds, loading };
}
