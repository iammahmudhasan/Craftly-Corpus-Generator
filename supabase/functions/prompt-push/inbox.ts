import type { Admin } from './subscriptions.ts';

export interface InboxEntry {
  kind: string;
  title: string;
  body: string;
  url?: string;
  tag?: string;
  /** Skip accounts that already got this exact text within this many hours. */
  dedupeHours?: number;
}

/**
 * Keeps a copy of a push in each account's inbox, so the website bell can count what was
 * missed. `userIds` null means every account. A failure here never stops the push itself.
 */
export async function recordInbox(admin: Admin, userIds: string[] | null, entry: InboxEntry): Promise<number> {
  if (userIds && !userIds.length) return 0;
  const { data, error } = await admin.rpc('record_user_notifications', {
    p_user_ids: userIds,
    p_kind: entry.kind,
    p_title: entry.title,
    p_body: entry.body,
    p_url: entry.url ?? '/',
    p_tag: entry.tag ?? null,
    p_dedupe_hours: entry.dedupeHours ?? 0,
  });
  if (error) {
    console.error('record_user_notifications failed', error.message);
    return 0;
  }
  return Number(data) || 0;
}
