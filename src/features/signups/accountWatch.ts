import { useEffect, useRef, useState } from 'react';
import { startPoll, type Poll } from '../../lib/poll';
import { SIGNUP_STATE_MESSAGE } from './signups.constants';
import { fetchSignupState } from './signups.service';

/** How often the sign-in page asks again while an account waits. */
const ASK_AGAIN_MS = [60_000, 75_000] as const;

interface AccountWatchOptions {
  /** What stands in the email field; another address ends the watch. */
  email: string;
  captchaToken: string | null;
  /** The form is sending; it needs the captcha token itself. */
  busy: boolean;
  renewCaptcha: () => void;
  /** `good`: the account is approved. */
  onAnswer: (message: string, good: boolean) => void;
}

/**
 * Says why an account cannot sign in, and keeps asking while it waits, so an approval shows on the open
 * page by itself. Supabase Auth gives one answer for a waiting and for a closed account.
 */
export function useAccountWatch({ email, captchaToken, busy, renewCaptcha, onAnswer }: AccountWatchOptions) {
  const [watched, setWatched] = useState<{ email: string; now: boolean } | null>(null);
  const latest = useRef({ captchaToken, busy, renewCaptcha, onAnswer });
  latest.current = { captchaToken, busy, renewCaptcha, onAnswer };
  const poll = useRef<Poll | null>(null);
  /** Nobody has answered since the refused sign-in. */
  const unanswered = useRef(false);

  const stop = () => setWatched(null);
  /** 'now' after a refused sign-in, 'later' right after applying. */
  const start = (address: string, when: 'now' | 'later') => setWatched({ email: address.trim(), now: when === 'now' });

  const active = watched !== null && watched.email === email.trim() ? watched : null;

  useEffect(() => {
    if (!active) return;
    let over = false;
    unanswered.current = active.now;
    const mine = startPoll(
      async () => {
        const token = latest.current.captchaToken;
        if (!token || latest.current.busy) return false;
        const state = await fetchSignupState(active.email, token).finally(() => latest.current.renewCaptcha());
        if (over || !state) return false;
        // Somebody who has just applied already reads that the request waits.
        if (state !== 'waiting' || unanswered.current) latest.current.onAnswer(SIGNUP_STATE_MESSAGE[state], state === 'open');
        unanswered.current = false;
        if (state !== 'waiting') setWatched(null);
        return true;
      },
      { every: () => ASK_AGAIN_MS, now: false }
    );
    poll.current = mine;
    return () => {
      over = true;
      poll.current = null;
      mine.stop();
    };
  }, [active]);

  // The sign-in used the captcha token up; the first question goes out with the next one.
  useEffect(() => {
    if (captchaToken && !busy && unanswered.current) poll.current?.soon(0);
  }, [captchaToken, busy, active]);

  return { start, stop };
}
