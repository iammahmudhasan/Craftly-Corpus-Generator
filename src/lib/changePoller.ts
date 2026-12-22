/**
 * Polls a cheap change marker and calls onChange only when it differs from the last one.
 *
 * Replaces realtime postgres_changes fan-out for busy tables (upload_load_safety migration):
 * with realtime, every open tab reloaded after every change anywhere, so load grew with the
 * square of the users. A poller costs one tiny query per tab per interval, whatever the
 * upload rate. Polls only while the tab is visible; a tab that becomes visible polls at
 * once. The interval is jittered so tabs opened together do not poll in step.
 */
export interface ChangePollerOptions {
  readMarker: () => Promise<string | null>;
  onChange: () => void;
  minIntervalMs: number;
  maxIntervalMs: number;
  /** A shorter or longer wait for the next read only, e.g. while a live connection is down. */
  delayRange?: () => [number, number];
}

export function nextPollDelay(minMs: number, maxMs: number, random: () => number = Math.random): number {
  const lo = Math.max(1000, Math.min(minMs, maxMs));
  const hi = Math.max(lo, maxMs);
  return Math.round(lo + (hi - lo) * random());
}

export function startChangePoller(opts: ChangePollerOptions): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last: string | null = null;
  let inFlight = false;
  const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

  const schedule = () => {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    const [min, max] = opts.delayRange?.() ?? [opts.minIntervalMs, opts.maxIntervalMs];
    timer = setTimeout(() => void poll(), nextPollDelay(min, max));
  };

  const poll = async () => {
    timer = null;
    if (stopped) return;
    if (isHidden() || inFlight) {
      // A hidden tab waits for visibilitychange; nothing is scheduled meanwhile.
      if (!isHidden()) schedule();
      return;
    }
    inFlight = true;
    try {
      const marker = await opts.readMarker();
      if (marker !== null) {
        if (last !== null && marker !== last && !stopped) opts.onChange();
        last = marker;
      }
    } catch {
      // A failed read is retried on the next tick; the page keeps what it shows.
    } finally {
      inFlight = false;
      schedule();
    }
  };

  const onVisibility = () => {
    if (!isHidden() && !inFlight) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void poll(), 300 + Math.round(Math.random() * 1200));
    }
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
  void poll();

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
  };
}
