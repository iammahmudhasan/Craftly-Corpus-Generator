import { useEffect, useState } from 'react';
import { startChangePoller } from '../../lib/changePoller';
import { uniqueRealtimeChannelName } from '../../lib/realtimeChannel';
import { supabase } from '../../lib/supabase';
import { fetchSignupWaiting } from './signups.service';
import type { SignupWaiting } from './signups.types';

/** With a live connection the poll is only a safety net; without one it carries the updates. */
const POLL_LIVE_MS: [number, number] = [25_000, 35_000];
const POLL_ALONE_MS: [number, number] = [4_000, 6_000];
/** Requests arriving together are read once. */
const GATHER_MS = 250;

/**
 * How many sign-ups wait, kept current on any page of someone who runs the workspace.
 * `marker` changes with every request and decision.
 */
export function useWaitingSignups(enabled: boolean): SignupWaiting {
  const [waiting, setWaiting] = useState<SignupWaiting>({ count: 0, marker: '' });
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let live = false;
    let gather: ReturnType<typeof setTimeout> | null = null;
    const read = async () => {
      const next = await fetchSignupWaiting();
      if (!cancelled && next) setWaiting((prev) => (prev.marker === next.marker ? prev : next));
      return next?.marker ?? null;
    };
    const channel = supabase
      .channel(uniqueRealtimeChannelName('signup_requests'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'signup_requests' }, () => {
        if (gather) return;
        gather = setTimeout(() => {
          gather = null;
          void read();
        }, GATHER_MS);
      })
      .subscribe((status) => {
        live = status === 'SUBSCRIBED';
      });
    const stop = startChangePoller({
      readMarker: read,
      onChange: () => undefined,
      minIntervalMs: POLL_LIVE_MS[0],
      maxIntervalMs: POLL_LIVE_MS[1],
      delayRange: () => (live ? POLL_LIVE_MS : POLL_ALONE_MS),
    });
    return () => {
      cancelled = true;
      if (gather) clearTimeout(gather);
      stop();
      void supabase.removeChannel(channel);
    };
  }, [enabled]);
  return enabled ? waiting : { count: 0, marker: '' };
}
