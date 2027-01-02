import { dayOf } from '../../lib/days';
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

export function deviceLine(d: SignedInDevice, now = new Date()): string {
  if (!d.codeEntered) return `Password entered ${dayOf(d.signedInAt, now)}, but no code. Nothing was opened.`;
  return d.thisOne ? `Signed in ${dayOf(d.signedInAt, now)}.` : `Signed in ${dayOf(d.signedInAt, now)}. Last used ${dayOf(d.lastSeenAt, now)}.`;
}
