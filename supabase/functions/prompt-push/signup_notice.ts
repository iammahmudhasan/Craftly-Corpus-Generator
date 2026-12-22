import { sendPushToAll, type VapidConfig } from './push.ts';
import { recordInbox } from './inbox.ts';
import { applyOutcomes, loadSubscriptionsForUsers, type Admin } from './subscriptions.ts';

/** With the first request, then every minute (cron): tell admin devices about sign-ups waiting for approval. No names in the push. */
export async function handleSignupNotice(admin: Admin, vapid: VapidConfig) {
  const { data: fresh, error } = await admin.rpc('claim_signup_notices');
  if (error) throw new Error(error.message);
  const count = Number(fresh) || 0;
  if (count === 0) return { kind: 'idle', reason: 'no_new_signups' };

  const { data: ids, error: idsErr } = await admin.rpc('list_ops_alert_user_ids');
  if (idsErr) throw new Error(idsErr.message);
  const userIds = ((ids ?? []) as unknown[])
    .map((r) => (typeof r === 'string' ? r : String((r as Record<string, unknown>).list_ops_alert_user_ids ?? '')))
    .filter(Boolean);
  const subs = await loadSubscriptionsForUsers(admin, userIds);
  const payload = {
    title: 'New sign-up waiting for approval',
    body: count === 1 ? '1 new account is waiting for an admin to approve it.' : `${count} new accounts are waiting for an admin to approve them.`,
    tag: 'craftly-signup',
    url: '/#people',
  };
  const inbox = await recordInbox(admin, userIds, { kind: 'signup', ...payload });
  const outcomes = await sendPushToAll(subs, payload, vapid);
  return { kind: 'sent', new_signups: count, devices: subs.length, inbox, ...(await applyOutcomes(admin, subs, outcomes)) };
}
