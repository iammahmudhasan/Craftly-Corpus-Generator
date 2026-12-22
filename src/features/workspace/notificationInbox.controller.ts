import { useCallback, useEffect, useState } from 'react';
import { fetchInboxItems, fetchUnreadCount, markAllInboxRead, setAppIconBadge } from './notificationInbox.service';
import type { InboxItem } from './notificationInbox.model';

/** Fired when the count may have changed, so the phone bell and the sidebar bell agree. */
export const INBOX_EVENT = 'craftly:notification-inbox';
const POLL_MS = 60_000;

let lastCount = 0;

function announce(count: number) {
  lastCount = count;
  setAppIconBadge(count);
  window.dispatchEvent(new CustomEvent(INBOX_EVENT, { detail: count }));
}

async function refreshCount() {
  const count = await fetchUnreadCount();
  if (count !== null) announce(count);
}

/**
 * Unread server notifications for the bell. Refreshes on load, every minute, when the tab
 * comes back and when the service worker says a push arrived.
 */
export function useUnreadNotificationCount(enabled: boolean): number {
  const [count, setCount] = useState(lastCount);
  useEffect(() => {
    if (!enabled) return;
    const onEvent = (e: Event) => setCount(Number((e as CustomEvent).detail) || 0);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshCount();
    };
    const onWorker = (e: MessageEvent) => {
      if ((e.data as { type?: string } | null)?.type === 'craftly-push') void refreshCount();
    };
    window.addEventListener(INBOX_EVENT, onEvent);
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    navigator.serviceWorker?.addEventListener('message', onWorker);
    // Spread out, so pages opened together do not all ask in the same second.
    const timer = window.setInterval(onVisible, POLL_MS + Math.round(Math.random() * 20_000));
    void refreshCount();
    return () => {
      window.removeEventListener(INBOX_EVENT, onEvent);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
      navigator.serviceWorker?.removeEventListener('message', onWorker);
      window.clearInterval(timer);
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
