import { sendPushToAll, type VapidConfig } from './push.ts';
import { applyOutcomes, loadSubscriptionsForUsers, type Admin } from './subscriptions.ts';

interface ChatNotice {
  key: string;
  title: string;
  body: string;
  user_ids: string[];
}

/** With each message, and every minute for what was missed: new messages of private chats and groups, to the people in them who have not seen them. */
export async function handleChatNotice(admin: Admin, vapid: VapidConfig) {
  const { data, error } = await admin.rpc('claim_chat_notices');
  if (error) throw new Error(error.message);
  const notices = (Array.isArray(data) ? data : []) as ChatNotice[];
  const results = await Promise.all(
    notices.map(async (n) => {
      const subs = await loadSubscriptionsForUsers(admin, n.user_ids);
      const payload = { title: n.title, body: n.body, tag: n.key, url: `/#chat/${n.key}` };
      // The push is encrypted for each device. The text is not copied into the notification inbox.
      const outcomes = await sendPushToAll(subs, payload, vapid);
      return { devices: subs.length, ...(await applyOutcomes(admin, subs, outcomes)) };
    })
  );
  return { kind: notices.length ? 'sent' : 'idle', notices: notices.length, devices: results.reduce((sum, r) => sum + r.devices, 0) };
}
