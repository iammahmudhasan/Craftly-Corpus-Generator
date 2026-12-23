import { sendPush, type VapidConfig } from './push.ts';
import { applyOutcomes, loadSubscriptionsForUsers, type Admin } from './subscriptions.ts';

/** Rings the devices of the people being called; when nobody answered, the same notification becomes "Missed call". */
export async function handleCallNotice(admin: Admin, vapid: VapidConfig, body: { call?: unknown; kind?: unknown }) {
  const kind = body.kind === 'missed' ? 'missed' : 'ring';
  if (!/^[0-9a-f-]{36}$/.test(String(body.call ?? ''))) return { error: 'call is required' };
  const { data, error } = await admin.rpc('call_notice', { p_call: body.call, p_kind: kind });
  if (error) throw new Error(error.message);
  const people = (data?.people ?? []) as { user_id: string; token: string }[];
  if (!people.length) return { kind: 'idle' };
  const type = data.video ? 'video call' : 'voice call';
  const payload = { title: data.title, body: kind === 'missed' ? `Missed ${type}` : `Incoming ${type}`, tag: `call-${body.call}`, url: `/#chat/${data.key}`, ring: kind === 'ring' };
  const sent = await Promise.all(people.map(async (p) => {
    const subs = await loadSubscriptionsForUsers(admin, [p.user_id]);
    // The phone calls this address when it rings, so the caller reads "Ringing" and not "Calling".
    const own = kind === 'ring' ? { ...payload, rang: `${Deno.env.get('SUPABASE_URL')}/functions/v1/prompt-push?action=call_rang&token=${p.token}` } : payload;
    // A phone that was off must not ring for a call that is long over.
    const outcomes = await Promise.all(subs.map((s) => sendPush(s, own, vapid, kind === 'ring' ? 40 : undefined)));
    return { subs, outcomes };
  }));
  const subs = sent.flatMap((s) => s.subs);
  return { kind, devices: subs.length, ...(await applyOutcomes(admin, subs, sent.flatMap((s) => s.outcomes))) };
}

/** Only the phone that got the push knows the token. */
export async function handleCallRang(admin: Admin, token: string) {
  if (!/^[0-9a-f-]{36}$/.test(token)) return;
  await admin.rpc('call_rang', { p_token: token });
}
