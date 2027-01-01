import { deviceName } from '../_shared/device_name.ts';
import { recordInbox } from './inbox.ts';
import { sendPushToAll, type VapidConfig } from './push.ts';
import { applyOutcomes, loadSubscriptionsForUsers, type Admin } from './subscriptions.ts';

/** Every minute while there is news (cron): a sign-in from a device the account never used (docs/decisions/0073). */
export async function handleDeviceNotice(admin: Admin, vapid: VapidConfig) {
  const { data, error } = await admin.rpc('claim_new_devices');
  if (error) throw new Error(error.message);
  const fresh = (data ?? []) as { user_id: string; user_agent: string | null }[];
  let devices = 0;
  for (const { user_id, user_agent } of fresh) {
    const name = deviceName(user_agent ?? '').replace('this device', 'an unknown device');
    const payload = {
      title: 'New sign-in to your account',
      body: `${name}. Was it you? Then there is nothing to do. If not, open your profile, sign out everywhere and change your password.`,
      tag: 'craftly-device',
      url: '/#account',
    };
    await recordInbox(admin, [user_id], { kind: 'security', ...payload });
    const subs = await loadSubscriptionsForUsers(admin, [user_id]);
    if (subs.length) await applyOutcomes(admin, subs, await sendPushToAll(subs, payload, vapid));
    devices += subs.length;
  }
  return { kind: fresh.length ? 'sent' : 'idle', new_devices: fresh.length, devices };
}
