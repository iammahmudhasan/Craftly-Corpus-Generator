import { useSyncExternalStore } from 'react';
import { onSignal } from '../../lib/live';
import { pollDelay } from '../../lib/poll';
import { CHAT_CACHE_PREFIX } from '../../lib/workspaceChat';
import type { ReadHere } from './chat.model';
import { markUnitChatSeen } from './chat.service';
import { onSessionReset } from './crypto/session';

/**
 * What this person has read on this device (docs/decisions/0043). The server is told until it has heard it, also after
 * the chat is closed, after a break in the connection and after the page starts again.
 */
const KEY = `${CHAT_CACHE_PREFIX}read`;
const KEPT = 80;
/** A chat in which messages come fast is reported at most this often. */
const EVERY_MS = 4_000;
/** The answer with the newest messages is usually here by then, so one report covers them. */
const FIRST_MS = 400;

let reads: Map<string, ReadHere> | null = null;
const all = (): Map<string, ReadHere> => (reads ??= stored());
const listeners = new Set<() => void>();
let version = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let due = Infinity;
let busy = false;
let failures = 0;
let notBefore = 0;

function stored(): Map<string, ReadHere> {
  try {
    const rows = JSON.parse(window.localStorage.getItem(KEY) ?? '[]') as unknown;
    return new Map(Array.isArray(rows) ? (rows as [string, ReadHere][]) : []);
  } catch {
    return new Map();
  }
}

function set(key: string, read: ReadHere): void {
  const map = all();
  map.delete(key);
  map.set(key, read);
  for (const old of [...map.keys()].slice(0, Math.max(0, map.size - KEPT))) if (map.get(old)?.toldAt) map.delete(old);
  changed();
}

function changed(): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify([...all()]));
  } catch {
    // Storage is full or closed: it is still told while the page is open.
  }
  version++;
  listeners.forEach((l) => l());
}

const untold = () => [...all()].filter(([, r]) => r.toldAt === null);

function plan(ms: number): void {
  const at = Math.max(Date.now() + ms, notBefore);
  if (busy || at >= due) return;
  clearTimeout(timer);
  due = at;
  timer = setTimeout(() => void tell(), at - Date.now());
}

async function tell(): Promise<void> {
  due = Infinity;
  const [next] = untold();
  if (!next || busy) return;
  busy = true;
  const [key, read] = next;
  const began = Date.now();
  try {
    await markUnitChatSeen(key, read.until);
    failures = 0;
    notBefore = 0;
    // Something newer may have been read while the answer was on its way.
    if (all().get(key) === read) set(key, { ...read, toldAt: Date.now() });
  } catch {
    failures++;
    notBefore = Date.now() + pollDelay([3_000, 5_000], Date.now() - began, failures);
    // To the end of the line, so one chat never keeps the others waiting.
    const now = all().get(key);
    if (now) set(key, now);
  }
  busy = false;
  const [waiting] = untold();
  if (waiting) plan(waiting[0] === key ? EVERY_MS : 0);
}

/** The notice of a chat that is in front of its reader leaves the phone. */
function clearNotice(key: string): void {
  void navigator.serviceWorker
    ?.getRegistration()
    .then((worker) => worker?.getNotifications({ tag: key }))
    .then((notices) => notices?.forEach((n) => n.close()))
    .catch(() => undefined);
}

/** Read up to this message; without one, everything there is now. An own message needs no report. */
export function noteRead(key: string, until: string | null, own = false): void {
  const before = all().get(key);
  if (before && until !== null && before.until !== null && Date.parse(until) <= Date.parse(before.until)) return;
  if (own) return void (before && set(key, { ...before, until }));
  const lately = before?.toldAt ? before.toldAt + EVERY_MS - Date.now() : 0;
  set(key, { until, toldAt: null });
  clearNotice(key);
  plan(Math.max(FIRST_MS, lately));
}

/** Marked as unread by hand: an older report must not undo that. */
export function forgetRead(key: string): void {
  if (all().delete(key)) changed();
}

export const readHere = (key: string): ReadHere | undefined => all().get(key);
/** Whether the message of that time was on the screen here. */
export function hasRead(key: string, at: string | null): boolean {
  const until = all().get(key)?.until;
  return Boolean(at && until && Date.parse(at) <= Date.parse(until));
}
export const readsWaiting = (): boolean => untold().length > 0;

/** Held by the open workspace: tells what an earlier visit could not. */
export function keepReading(): () => void {
  const again = () => {
    notBefore = 0;
    if (readsWaiting()) plan(Math.random() * 1_000);
  };
  again();
  const stop = onSignal('back', again);
  window.addEventListener('online', again);
  return () => {
    stop();
    window.removeEventListener('online', again);
  };
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useReads = (): number => useSyncExternalStore(subscribe, () => version);

onSessionReset(() => {
  reads = null;
  clearTimeout(timer);
  due = Infinity;
  notBefore = 0;
  failures = 0;
});
