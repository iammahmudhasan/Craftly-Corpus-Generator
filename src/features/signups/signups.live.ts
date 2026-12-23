import { useEffect, useState } from 'react';
import { keepSeen, lastSeen } from '../../lib/lastSeen';
import { isLive, onSignal } from '../../lib/live';
import { startPoll } from '../../lib/poll';
import { fetchSignupWaiting } from './signups.service';
import type { SignupWaiting } from './signups.types';

/** The live line says when somebody applies; without it, asking carries the news. */
const POLL_LIVE_MS = [60_000, 90_000] as const;
const POLL_ALONE_MS = [6_000, 9_000] as const;
/** Requests arriving together are read once. */
const GATHER_MS = 250;

/**
 * How many sign-ups wait, kept current on any page of someone who runs the workspace.
 * Starts with the last count of this device; `known` is false until there is one. `marker` changes with every request and decision.
 */
export function useWaitingSignups(adminId: string | null): SignupWaiting & { known: boolean } {
  const [waiting, setWaiting] = useState<SignupWaiting | null>(null);
  useEffect(() => {
    setWaiting(lastSeen<SignupWaiting>('signups', adminId));
    if (!adminId) return;
    let cancelled = false;
    const poll = startPoll(
      async () => {
        const next = await fetchSignupWaiting();
        if (!cancelled && next) {
          keepSeen('signups', adminId, next);
          setWaiting((prev) => (prev?.marker === next.marker && prev.count === next.count ? prev : next));
        }
        return next !== null;
      },
      { every: () => (isLive() ? POLL_LIVE_MS : POLL_ALONE_MS) }
    );
    const stops = [onSignal('signup', () => poll.soon(GATHER_MS)), onSignal('back', () => poll.soon(GATHER_MS))];
    return () => {
      cancelled = true;
      poll.stop();
      stops.forEach((end) => end());
    };
  }, [adminId]);
  return { count: 0, marker: '', ...waiting, known: adminId === null || waiting !== null };
}
