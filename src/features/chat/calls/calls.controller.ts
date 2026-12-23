import { useEffect, useSyncExternalStore } from 'react';
import { subscribeCalls } from '../chat.service';
import { onChatSignal } from '../chatUnread.controller';
import { noteTyping } from '../typing';
import { useKeyState } from '../crypto/session';
import { hangUp, prepareCall, takeNudge } from './callSession';
import { fetchMyCalls } from './calls.service';
import type { CallView, Nudge } from './calls.types';

const POLL_MS = 20_000;
const LIVE_MS = 4_000;

/** Calls going on in this person's chats. */
let calls: CallView[] = [];
const listeners = new Set<() => void>();
const publish = (next: CallView[]) => {
  if (!next.length && !calls.length) return;
  calls = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useMyCalls = (): CallView[] => useSyncExternalStore(subscribe, () => calls);

let look: () => void = () => undefined;
export const lookForCalls = () => look();

/** Runs once, while the workspace is open on any page: notices a call by the live signal, a push, or by asking. */
export function useCallWatch(userId: string): void {
  const { status } = useKeyState();
  useEffect(() => {
    if (status !== 'ready') return;
    let live = true;
    let timer: number | undefined;
    let turn = 0;
    /** A page in the background asks only when it was told to. */
    const read = async (told = false) => {
      const mine = ++turn;
      window.clearTimeout(timer);
      const found = told || document.visibilityState === 'visible' || calls.length ? await fetchMyCalls().catch(() => null) : null;
      if (!live || mine !== turn) return;
      if (found) {
        for (const c of found) if (c.rings && c.people.some((p) => p.user_id === userId && p.state === 'ringing')) prepareCall(c);
        publish(found);
      }
      timer = window.setTimeout(() => void read(), calls.length ? LIVE_MS : POLL_MS + Math.random() * 8_000);
    };
    look = () => void read();
    void read();
    const stopLive = subscribeCalls(userId, (payload) => {
      takeNudge(payload as Nudge);
      // A note is only for the call this page is in.
      if (!payload.note) void read(true);
    }, noteTyping);
    const stopSignal = onChatSignal(look);
    return () => {
      live = false;
      window.clearTimeout(timer);
      stopLive();
      stopSignal();
      publish([]);
      hangUp();
    };
  }, [userId, status]);
}
