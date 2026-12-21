// Backpressure for uploads (upload_load_safety migration). An archive waits in Supabase
// Storage only until the offload moves it to R2; while Supabase Storage is near its
// ceiling, or the uploader already has many archives waiting, a new upload is refused
// with 503 and Retry-After instead of filling the storage. The CLI waits and retries.
import { corsHeaders } from './upload_http.ts';

const MESSAGES: Record<string, string> = {
  storage_busy: 'Upload storage is busy moving archives to long-term storage; nothing was stored. Retry in about a minute.',
  queue_full: 'You already have many archives waiting to be stored; nothing was stored. Retry in about half a minute.',
};

function busyResponse(status: number, code: string, message: string, retryAfter: number): Response {
  return new Response(
    JSON.stringify({ code, error: message, retryable: true, retry_after_seconds: retryAfter }, null, 2),
    { status, headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Retry-After': String(retryAfter) } }
  );
}

/**
 * 429 when a non-admin account is over its upload rate (take_upload_token), 503 when the
 * uploader may not stage another archive now, else null. A failed check does not block.
 */
// deno-lint-ignore no-explicit-any
export async function uploadCapacityRefusal(supabaseAdmin: any, userId: string | null, isAdmin = false): Promise<Response | null> {
  if (userId && !isAdmin) {
    try {
      const { data: wait, error } = await supabaseAdmin.rpc('take_upload_token', { p_user: userId });
      if (!error && Number(wait) > 0) {
        return busyResponse(429, 'rate_limited', `Too many uploads from this account; nothing was stored. Retry in ${Number(wait)} seconds.`, Number(wait));
      }
    } catch {
      // fail open
    }
  }
  try {
    const { data, error } = await supabaseAdmin.rpc('upload_capacity', { p_user: userId });
    if (error || !data || data.ok !== false) return null;
    const reason = String(data.reason || 'storage_busy');
    const retryAfter = Math.max(5, Number(data.retry_after_seconds) || 60);
    return busyResponse(503, reason, MESSAGES[reason] ?? MESSAGES.storage_busy, retryAfter);
  } catch {
    return null;
  }
}
