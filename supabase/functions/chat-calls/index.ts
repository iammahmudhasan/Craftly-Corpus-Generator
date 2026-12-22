import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { withEdgeErrorLog } from '../_shared/edge_errors.ts';

/**
 * chat-calls: addresses that help two browsers reach each other (docs/decisions/0038).
 *   POST ?action=ice  somebody in a call: a public STUN address, and a Cloudflare TURN relay with a password for this call.
 * The relay passes on packets it cannot read. Without CF_TURN_KEY_ID and CF_TURN_KEY_TOKEN only STUN is given.
 */
const STUN = { urls: ['stun:stun.cloudflare.com:3478'] };
const TTL_SECONDS = 12 * 60 * 60;

const headers: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

async function relay(): Promise<unknown[] | null> {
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

Deno.serve(withEdgeErrorLog('chat-calls', async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST' || new URL(req.url).searchParams.get('action') !== 'ice') return json({ error: 'Unknown action' }, 404);
  const authorization = req.headers.get('authorization') ?? '';
  if (!/^Bearer .+/i.test(authorization)) return json({ error: 'Sign in required' }, 401);
  const asCaller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data, error } = await asCaller.rpc('can_get_relay');
  if (error || data !== true) return json({ error: 'You are not in a call' }, 403);
  try {
    const servers = await relay();
    return json({ servers: servers ?? [STUN], relay: servers !== null });
  } catch (err) {
    console.error('TURN:', err instanceof Error ? err.message : err);
    return json({ servers: [STUN], relay: false });
  }
}));
