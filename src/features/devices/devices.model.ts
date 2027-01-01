import { deviceName } from '../../lib/device';
import type { SignedInDevice } from './devices.types';

export function toDevice(row: Record<string, unknown>): SignedInDevice {
  const agent = String(row.user_agent ?? '');
  return {
    id: String(row.id),
    name: deviceName(agent).replace('this device', 'an unknown device'),
    phone: /Android|iPhone|iPad/.test(agent),
    signedInAt: String(row.signed_in_at ?? ''),
    lastSeenAt: String(row.last_seen_at ?? ''),
    thisOne: row.this_one === true,
    codeEntered: row.code_entered === true,
  };
}

const date = (at: Date) => at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** "today", "yesterday" or the date. A session says at most once an hour that it is in use, so no time of day. */
export function dayOf(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()) / 86_400_000);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : date(at);
}

export function deviceLine(d: SignedInDevice, now = new Date()): string {
  if (!d.codeEntered) return `Password entered ${dayOf(d.signedInAt, now)}, but no code. Nothing was opened.`;
  return d.thisOne ? `Signed in ${dayOf(d.signedInAt, now)}.` : `Signed in ${dayOf(d.signedInAt, now)}. Last used ${dayOf(d.lastSeenAt, now)}.`;
}
