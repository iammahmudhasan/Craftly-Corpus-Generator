/** Addresses with which a browser finds its way through its network (docs/decisions/0038). The relay cannot read what it passes on. */
export const STUN = { urls: ['stun:stun.cloudflare.com:3478'] };
const TTL_SECONDS = 12 * 60 * 60;

/** A Cloudflare TURN relay with a password for this call. Null without CF_TURN_KEY_ID and CF_TURN_KEY_TOKEN. */
export async function relay(): Promise<unknown[] | null> {
  const id = (Deno.env.get('CF_TURN_KEY_ID') ?? '').trim();
  const token = (Deno.env.get('CF_TURN_KEY_TOKEN') ?? '').trim();
  if (!/^[0-9a-f]{32}$/i.test(id) || !token) return null;
  const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: TTL_SECONDS }),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`TURN answered HTTP ${res.status}`);
  const { iceServers } = (await res.json()) as { iceServers: { urls: string | string[] }[] | { urls: string | string[] } };
  // Browsers wait long for port 53, which most networks close.
  return [iceServers].flat().map((s) => ({ ...s, urls: [s.urls].flat().filter((u) => !/:53(\?|$)/.test(u)) }));
}
