import { startPoll } from './poll';

/**
 * Polls a cheap change marker and calls onChange only when it differs from the last one.
 *
 * Replaces realtime postgres_changes fan-out for busy tables (upload_load_safety migration):
 * with realtime, every open tab reloaded after every change anywhere, so load grew with the
 * square of the users. A poller costs one tiny query per tab per interval, whatever the
 * upload rate. Polls only while the tab is visible; a tab that becomes visible polls at
 * once. The interval is jittered so tabs opened together do not poll in step (lib/poll).
 */
export interface ChangePollerOptions {
  readMarker: () => Promise<string | null>;
  onChange: () => void;
  minIntervalMs: number;
  maxIntervalMs: number;
  /** A shorter or longer wait for the next read only, e.g. while a live connection is down. */
  delayRange?: () => [number, number];
}

export function startChangePoller(opts: ChangePollerOptions): () => void {
  let stopped = false;
  let last: string | null = null;
  const poll = startPoll(
    async () => {
      const marker = await opts.readMarker();
      // Unreadable: the page keeps what it shows, and the next question waits longer.
      if (marker === null) return false;
      if (last !== null && marker !== last && !stopped) opts.onChange();
      last = marker;
      return true;
    },
    { every: () => opts.delayRange?.() ?? [opts.minIntervalMs, opts.maxIntervalMs] }
  );
  return () => {
    stopped = true;
    poll.stop();
  };
}
