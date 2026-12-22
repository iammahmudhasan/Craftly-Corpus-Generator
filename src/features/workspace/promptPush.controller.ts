import { useCallback, useEffect, useState } from 'react';
import type { PromptNotifyPermission } from './promptNotify.service';
import {
  PUSH_ON_EVENT,
  fetchPushConfig,
  getBrowserSubscription,
  isPushSupported,
  readPushOptOut,
  readPushTestDone,
  sendPromptPushTest,
  subscribeToPromptPush,
  unsubscribeFromPromptPush,
  writePushTestDone,
} from './promptPush.service';

/** unsupported: browser has no Web Push; unavailable: server push not configured. */
export type PromptPushState = 'checking' | 'unsupported' | 'unavailable' | 'off' | 'on';

export interface PromptPushResult {
  state: PromptPushState;
  busy: boolean;
  message: string;
  /** A test already reached this device once; it is not offered again. */
  tested: boolean;
  enable: () => Promise<void>;
  disable: () => Promise<void>;
  sendTest: () => Promise<void>;
}

/**
 * Background (site closed) notifications. When permission is already granted and the contributor
 * has not turned push off, the subscription is created or refreshed for the signed-in user.
 */
export function usePromptPush(permission: PromptNotifyPermission, autoSync: boolean): PromptPushResult {
  const [state, setState] = useState<PromptPushState>(() => (isPushSupported() ? 'checking' : 'unsupported'));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [tested, setTested] = useState(readPushTestDone);

  useEffect(() => {
    if (!isPushSupported()) return;
    let cancelled = false;
    void (async () => {
      const cfg = await fetchPushConfig();
      if (cancelled) return;
      if (!cfg.enabled) return setState('unavailable');
      let sub = await getBrowserSubscription();
      if (autoSync && permission === 'granted' && !readPushOptOut()) {
        try {
          sub = (await subscribeToPromptPush()) ? await getBrowserSubscription() : sub;
        } catch {
          // Leave the state as found; the toggle lets the contributor retry.
        }
      }
      if (!cancelled) setState(sub && permission === 'granted' ? 'on' : 'off');
    })();
    return () => {
      cancelled = true;
    };
  }, [permission, autoSync]);

  useEffect(() => {
    const onSubscribed = () => {
      setState('on');
      setMessage('');
    };
    window.addEventListener(PUSH_ON_EVENT, onSubscribed);
    return () => window.removeEventListener(PUSH_ON_EVENT, onSubscribed);
  }, []);

  const run = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }, []);

  const enable = useCallback(
    () =>
      run(async () => {
        const ok = await subscribeToPromptPush();
        setState(ok ? 'on' : 'off');
        if (!ok) setMessage('Could not turn on background notifications on this device.');
      }),
    [run]
  );
  const disable = useCallback(
    () =>
      run(async () => {
        await unsubscribeFromPromptPush();
        setState('off');
      }),
    [run]
  );
  const sendTest = useCallback(
    () =>
      run(async () => {
        const res = await sendPromptPushTest();
        if (res.ok) {
          writePushTestDone();
          setTested(true);
          setMessage('Test sent. This device is set up; you will not need to test it again.');
        } else setMessage(res.message);
      }),
    [run]
  );

  return { state, busy, message, tested, enable, disable, sendTest };
}
