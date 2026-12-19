/**
 * CLI/API key "last used" bookkeeping. Writing last_used_at on every request made a
 * bulk download or upload (hundreds of calls a minute) one extra UPDATE per call;
 * the time is now refreshed at most once per KEY_USAGE_REFRESH_MS per key.
 */
export const KEY_USAGE_REFRESH_MS = 10 * 60 * 1000;

export function keyUsageIsStale(lastUsedAt: string | null | undefined, now = Date.now()): boolean {
  if (!lastUsedAt) return true;
  const at = new Date(lastUsedAt).getTime();
  return !Number.isFinite(at) || now - at >= KEY_USAGE_REFRESH_MS;
}

export async function touchKeyUsage(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  key: { id: string; last_used_at?: string | null }
): Promise<void> {
  if (!keyUsageIsStale(key.last_used_at)) return;
  try {
    await supabaseAdmin.from('cli_api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', key.id);
  } catch {
    // Usage time is informational; never fail the request over it.
  }
}
