import { useSyncExternalStore } from 'react';
import { sayTyping } from './chat.service';
import { loadRing } from './crypto/keyring';

/** Said at most this often while somebody types, and believed a little longer. */
const SAY_MS = 4_000;
const KEEP_MS = 6_500;
/** A signal that comes this soon after the message was overtaken by it. */
const LATE_MS = 1_500;

const wrote = new Map<string, number>();
const writing = new Map<string, Map<string, number>>();
let shown: Record<string, string[]> = {};
const listeners = new Set<() => void>();

function publish(): void {
  const now = Date.now();
  const next: Record<string, string[]> = {};
  for (const [key, people] of writing) {
    for (const [id, until] of people) if (until <= now) people.delete(id);
    if (people.size) next[key] = [...people.keys()];
    else writing.delete(key);
  }
  shown = next;
  listeners.forEach((l) => l());
}

/** The live signal that somebody writes in a chat. */
export function noteTyping(payload: Record<string, unknown>): void {
  if (typeof payload.key !== 'string' || typeof payload.by !== 'string') return;
  if (Date.now() - (wrote.get(`${payload.key}|${payload.by}`) ?? 0) < LATE_MS) return;
  const people = writing.get(payload.key) ?? new Map<string, number>();
  people.set(payload.by, Date.now() + KEEP_MS);
  writing.set(payload.key, people);
  publish();
  window.setTimeout(publish, KEEP_MS + 50);
}

/** Their message has arrived. */
export function stoppedTyping(key: string, id: string): void {
  wrote.set(`${key}|${id}`, Date.now());
  if (writing.get(key)?.delete(id)) publish();
}

const NOBODY: string[] = [];
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useTyping = (key: string): string[] => useSyncExternalStore(subscribe, () => shown[key] ?? NOBODY);

const said = new Map<string, number>();
export function typed(key: string, people: number): void {
  if (Date.now() - (said.get(key) ?? 0) < SAY_MS) return;
  said.set(key, Date.now());
  // Who is in the chat is asked while they write, not when they press Send.
  loadRing(key, SAY_MS - 500).catch(() => undefined);
  if (people > 32) return;
  sayTyping(key).catch(() => undefined);
}
