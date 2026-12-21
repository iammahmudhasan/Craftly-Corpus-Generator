/** Server notification inbox (public.user_notifications): unread count, recent items, mark read. */
import { supabase } from '../../lib/supabase';
import { toInboxItem, type InboxItem } from './notificationInbox.model';

export async function fetchUnreadCount(): Promise<number | null> {
  const { data, error } = await supabase.rpc('my_unread_notification_count');
  if (error) return null;
  return Number(data) || 0;
}

export async function fetchInboxItems(limit = 30): Promise<InboxItem[]> {
  const { data, error } = await supabase
    .from('user_notifications')
    .select('id, kind, title, body, url, created_at, read_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return (data as Record<string, unknown>[]).map(toInboxItem);
}

export async function markAllInboxRead(): Promise<boolean> {
  const { error } = await supabase.rpc('mark_my_notifications_read');
  return !error;
}

/** The number on the installed app's icon, where the browser supports it. */
export function setAppIconBadge(count: number): void {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  try {
    if (count > 0) void nav.setAppBadge?.(count)?.catch(() => undefined);
    else void nav.clearAppBadge?.()?.catch(() => undefined);
  } catch {
    // Not supported here: the in-page badge is enough.
  }
}
