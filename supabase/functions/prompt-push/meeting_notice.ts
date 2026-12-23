import { recordInbox } from './inbox.ts';
import { sendPush, type VapidConfig } from './push.ts';
import { applyOutcomes, loadSubscriptionsForUsers, type Admin } from './subscriptions.ts';

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Dhaka', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Invitations stay in the bell; that a meeting begins is only worth a push. */
export async function handleMeetingNotice(admin: Admin, vapid: VapidConfig, body: { meeting?: unknown; kind?: unknown; users?: unknown }) {
  const kind = String(body.kind);
  if (!/^[0-9a-f-]{36}$/.test(String(body.meeting ?? '')) || !['invited', 'soon', 'started'].includes(kind)) return { error: 'meeting and kind are required' };
  const { data, error } = await admin.rpc('meeting_notice', { p_meeting: body.meeting, p_kind: kind, p_users: Array.isArray(body.users) ? body.users : null });
  if (error) throw new Error(error.message);
  const users = (data?.user_ids ?? []) as string[];
  if (!users.length) return { kind: 'idle' };
  const text = kind === 'invited' ? `${data.by} invited you: ${when(data.starts_at)} (Dhaka time)` : kind === 'soon' ? 'Starts in a few minutes' : `${data.by} started the meeting. Tap to join`;
  const payload = { title: data.title, body: text, tag: `meeting-${body.meeting}`, url: `/#meetings/${data.code}` };
  const inbox = kind === 'invited' ? await recordInbox(admin, users, { kind: 'meeting', ...payload }) : 0;
  const subs = await loadSubscriptionsForUsers(admin, users);
  // A phone that was off need not hear of a meeting that is over.
  const outcomes = await Promise.all(subs.map((s) => sendPush(s, payload, vapid, kind === 'invited' ? undefined : 1800)));
  return { kind, inbox, devices: subs.length, ...(await applyOutcomes(admin, subs, outcomes)) };
}
