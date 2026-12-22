import { sendPushToAll } from '../prompt-push/push.ts';
import { applyOutcomes, loadSubscriptionsForUsers } from '../prompt-push/subscriptions.ts';
import type { Admin } from './context.ts';

/** Puts a security notice in the inbox and on every device of these accounts. Never stops the caller. */
export async function notify(admin: Admin, userIds: string[], title: string, body: string): Promise<void> {
  if (!userIds.length) return;
  try {
    const { error } = await admin.rpc('record_user_notifications', {
      p_user_ids: userIds, p_kind: 'security', p_title: title, p_body: body, p_url: '/', p_tag: null, p_dedupe_hours: 0,
    });
    if (error) console.error('[account-verify] inbox:', error.message);
    const [publicKey, privateKey, subject] = ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'].map((k) => Deno.env.get(k)?.trim());
    if (!publicKey || !privateKey || !subject) return;
    const subs = await loadSubscriptionsForUsers(admin, userIds);
    if (subs.length) await applyOutcomes(admin, subs, await sendPushToAll(subs, { title, body, tag: 'craftly-security', url: '/' }, { publicKey, privateKey, subject }));
  } catch (err) {
    console.error('[account-verify] notify:', err instanceof Error ? err.message : String(err));
  }
}
