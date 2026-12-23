import type { MeetingCard } from './meetings.types';

export interface Sorted {
  now: MeetingCard[];
  next: MeetingCard[];
  past: MeetingCard[];
}

/** On: somebody is in it, or its time has come. */
export function sorted(meetings: MeetingCard[], at = Date.now()): Sorted {
  const out: Sorted = { now: [], next: [], past: [] };
  for (const m of meetings) {
    const start = Date.parse(m.starts_at);
    if (m.ended_at) out.past.push(m);
    else if (m.here.length || (start <= at && at < start + m.minutes * 60_000)) out.now.push(m);
    else if (m.planned && start + m.minutes * 60_000 > at) out.next.push(m);
    else out.past.push(m);
  }
  out.next.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  out.past.sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at));
  return out;
}

export const timeText = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export function dayText(iso: string, now = new Date()): string {
  const day = new Date(iso);
  const days = Math.round((new Date(day).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return day.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
}

/** For the two fields of the form, in the time of this device. */
export function fieldsOf(date: Date): { day: string; time: string } {
  const two = (n: number) => String(n).padStart(2, '0');
  return { day: `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`, time: `${two(date.getHours())}:${two(date.getMinutes())}` };
}
/** The next half hour that is not too close. */
export function nextSlot(now = new Date()): Date {
  const slot = new Date(now.getTime() + 10 * 60_000);
  slot.setMinutes(slot.getMinutes() > 30 ? 60 : 30, 0, 0);
  return slot;
}

export const REPEATS = { none: 'Does not repeat', daily: 'Every day', weekly: 'Every week' } as const;
export const LENGTHS = [15, 30, 45, 60, 90, 120] as const;
export const lengthText = (minutes: number) => (minutes < 60 ? `${minutes} min` : minutes % 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes / 60} h`);
export const clockText = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
};
