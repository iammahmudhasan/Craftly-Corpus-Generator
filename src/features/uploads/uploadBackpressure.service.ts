import { supabase } from '../../lib/supabase';
import { UPLOAD_ROOM_MAX_WAIT_MS, retryAfterMs } from './uploadBackpressure.model';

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
    const cap = await fetchUploadCapacity();
    if (cap.ok) return 'ok';
    if (Date.now() - started > UPLOAD_ROOM_MAX_WAIT_MS) return 'timeout';
    params.onWait(cap.reason || 'storage_busy');
    await new Promise((resolve) => setTimeout(resolve, retryAfterMs(cap.retryAfterSeconds)));
  }
}
