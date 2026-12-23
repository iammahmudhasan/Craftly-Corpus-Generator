import { useEffect, useSyncExternalStore } from 'react';
import { isLive, onSignal } from '../../../lib/live';
import { pollDelay } from '../../../lib/poll';
import { onPush } from '../chatUnread.controller';
import { noteTyping } from '../typing';
import { useKeyState } from '../crypto/session';
import { hangUp, prepareCall, takeNudge } from './callSession';
import { fetchMyCalls } from './calls.service';
import type { CallView, Nudge } from './calls.types';

/** The live line and a push say when somebody calls; asking is for when neither came through. */
const POLL_LIVE_MS = [40_000, 60_000] as const;
const POLL_ALONE_MS = [10_000, 16_000] as const;
/** While a call goes on. */
const CALL_MS = [4_000, 4_000] as const;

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
    let failures = 0;
    /** A page in the background asks only when it was told to. */
    const read = async (told = false) => {
      const mine = ++turn;
      const began = Date.now();
      window.clearTimeout(timer);
      const ask = told || document.visibilityState === 'visible' || calls.length > 0;
      const found = ask ? await fetchMyCalls().catch(() => null) : null;
      if (!live || mine !== turn) return;
      failures = ask && !found ? failures + 1 : 0;
      if (found) {
        for (const c of found) if (c.rings && c.people.some((p) => p.user_id === userId && p.state === 'ringing')) prepareCall(c);
        publish(found);
      }
      timer = window.setTimeout(() => void read(), pollDelay(calls.length ? CALL_MS : isLive() ? POLL_LIVE_MS : POLL_ALONE_MS, Date.now() - began, failures));
    };
    look = () => void read();
    void read();
    const stopLive = onSignal('call', (payload) => {
      takeNudge(payload as Nudge);
      // A note is only for the call this page is in.
      if (!payload.note) void read(true);
    });
    const stopBack = onSignal('back', look);
    const stopTyping = onSignal('typing', noteTyping);
    const stopPush = onPush(look);
    const onVisible = () => document.visibilityState === 'visible' && look();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      window.clearTimeout(timer);
      stopLive();
      stopBack();
      stopTyping();
      stopPush();
      document.removeEventListener('visibilitychange', onVisible);
      publish([]);
      hangUp();
    };
  }, [userId, status]);
}
