import { sendPushToAll, type VapidConfig } from './push.ts';
import { applyOutcomes, loadSubscriptionsForUsers, type Admin } from './subscriptions.ts';

/** Rings the devices of the people being called; when nobody answered, the same notification becomes "Missed call". */
export async function handleCallNotice(admin: Admin, vapid: VapidConfig, body: { call?: unknown; kind?: unknown }) {
  const kind = body.kind === 'missed' ? 'missed' : 'ring';
  if (!/^[0-9a-f-]{36}$/.test(String(body.call ?? ''))) return { error: 'call is required' };
  const { data, error } = await admin.rpc('call_notice', { p_call: body.call, p_kind: kind });
  if (error) throw new Error(error.message);
  if (!data?.user_ids?.length) return { kind: 'idle' };
  const subs = await loadSubscriptionsForUsers(admin, data.user_ids);
  const type = data.video ? 'video call' : 'voice call';
  const payload = { title: data.title, body: kind === 'missed' ? `Missed ${type}` : `Incoming ${type}`, tag: `call-${body.call}`, url: `/#chat/${data.key}`, ring: kind === 'ring' };
  // A phone that was off must not ring for a call that is long over.
  const outcomes = await sendPushToAll(subs, payload, vapid, 10, kind === 'ring' ? 40 : undefined);
  return { kind, devices: subs.length, ...(await applyOutcomes(admin, subs, outcomes)) };
}
