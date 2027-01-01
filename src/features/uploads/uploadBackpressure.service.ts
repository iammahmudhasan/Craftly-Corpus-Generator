import { supabase } from '../../lib/supabase';
import { UPLOAD_ROOM_FRESH_MS, UPLOAD_ROOM_MAX_WAIT_MS, retryAfterMs } from './uploadBackpressure.model';

export interface UploadCapacity {
  ok: boolean;
  reason: string | null;
  retryAfterSeconds: number;
}

/** The server's answer to "may I stage another archive now?". A failed check reads as ok. */
export async function fetchUploadCapacity(): Promise<UploadCapacity> {
  try {
    const { data, error } = await supabase.rpc('upload_capacity');
    if (error || !data || typeof data !== 'object') return { ok: true, reason: null, retryAfterSeconds: 0 };
    const rec = data as Record<string, unknown>;
    return {
      ok: rec.ok !== false,
      reason: typeof rec.reason === 'string' ? rec.reason : null,
      retryAfterSeconds: Number(rec.retry_after_seconds) || 0,
    };
  } catch {
    return { ok: true, reason: null, retryAfterSeconds: 0 };
  }
}

let shared: { at: number; answer: Promise<UploadCapacity> } | null = null;

/**
 * One question for all files of a batch instead of a round trip per file. Asked when files are
 * added, so the answer is usually there when Upload is pressed. "Busy" is never kept.
 */
export function sharedUploadCapacity(now: number = Date.now()): Promise<UploadCapacity> {
  if (shared && now - shared.at < UPLOAD_ROOM_FRESH_MS) return shared.answer;
  const mine = { at: now, answer: fetchUploadCapacity() };
  shared = mine;
  void mine.answer.then((cap) => {
    if (!cap.ok && shared === mine) shared = null;
  });
  return mine.answer;
}

/**
 * Waits until the server has room for another staged archive. Returns 'ok', 'cancelled',
 * or 'timeout' after UPLOAD_ROOM_MAX_WAIT_MS. onWait is told the reason while waiting.
 */
export async function waitForUploadRoom(params: {
  isCancelled: () => boolean;
  onWait: (reason: string) => void;
}): Promise<'ok' | 'cancelled' | 'timeout'> {
  const started = Date.now();
  for (;;) {
    if (params.isCancelled()) return 'cancelled';
    const cap = await sharedUploadCapacity();
    if (cap.ok) return 'ok';
    if (Date.now() - started > UPLOAD_ROOM_MAX_WAIT_MS) return 'timeout';
    params.onWait(cap.reason || 'storage_busy');
    await new Promise((resolve) => setTimeout(resolve, retryAfterMs(cap.retryAfterSeconds)));
  }
}
