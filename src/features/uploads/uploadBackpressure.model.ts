/**
 * Pure rules for upload backpressure (upload_load_safety migration). When Supabase Storage
 * is near its ceiling or the commit slots are full, the server says "busy, retry later";
 * the browser waits with jittered exponential backoff instead of failing the file.
 */

/** Longest a file waits for room before it fails with a busy message. */
export const UPLOAD_ROOM_MAX_WAIT_MS = 15 * 60 * 1000;
/** How long one "there is room" answer serves every file; the storage policy checks each file itself. */
export const UPLOAD_ROOM_FRESH_MS = 15_000;
/** Busy commit retries, on top of the normal three attempts: with the 30 s cap about 11 minutes, enough for a burst of 1,000 uploads to drain through six commit slots. */
export const COMMIT_BUSY_MAX_RETRIES = 24;

/** True when a commit RPC was refused because every commit slot was busy (nothing stored). */
export function isCommitBusyError(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  const msg = String(err.message || '').toLowerCase();
  return msg.includes('craftly_busy') || (err.code === '55P03' && !msg.includes('timeout'));
}

/** 2, 4, 8, 16, 30, 30 ... seconds, each with up to 40% jitter so waiting tabs spread out. */
export function busyBackoffMs(retry: number, random: () => number = Math.random): number {
  const base = Math.min(30_000, 2_000 * 2 ** Math.max(0, retry));
  return Math.round(base * (1 + 0.4 * random()));
}

/** Wait for a server-given Retry-After (seconds), with jitter, clamped to 5..120 s. */
export function retryAfterMs(seconds: unknown, random: () => number = Math.random): number {
  const s = Math.min(120, Math.max(5, Number(seconds) || 30));
  return Math.round(s * 1000 * (0.8 + 0.4 * random()));
}

export const UPLOAD_BUSY_REASON: Record<string, string> = {
  storage_busy: 'The server is busy: earlier archives are still moving to permanent storage. It tries again by itself in a moment…',
  queue_full: 'Many of your archives are still waiting to be stored. It tries again by itself in a moment…',
  commit_busy: 'The database is busy. It tries again by itself in a few seconds…',
};

/** After fifteen minutes without room: nothing was sent, and the reason is the server, not the file. */
export const UPLOAD_ROOM_TIMEOUT_REASON =
  'The server had no room yet, so the file was not sent. Nothing is wrong with the file; press Retry Failed in a little while.';
