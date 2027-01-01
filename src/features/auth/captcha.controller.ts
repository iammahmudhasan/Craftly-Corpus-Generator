import { useRef, useState } from 'react';

/** Somebody who has to tick the box needs a moment. */
const WAIT_MS = 25_000;

/** The token of the bot check. It works once, and the form may be sent before it is there. */
export function useCaptcha() {
  const [token, setToken] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const waiting = useRef<((token: string) => void) | null>(null);

  const receive = (next: string | null) => {
    setToken(next);
    if (next) waiting.current?.(next);
  };
  const ready = (): Promise<string | null> =>
    token
      ? Promise.resolve(token)
      : new Promise((resolve) => {
          const end = (next: string | null) => {
            clearTimeout(timer);
            waiting.current = null;
            resolve(next);
          };
          const timer = setTimeout(() => end(null), WAIT_MS);
          waiting.current = end;
        });
  const renew = () => {
    setToken(null);
    setResetSignal((n) => n + 1);
  };
  return { token, receive, ready, renew, resetSignal };
}
