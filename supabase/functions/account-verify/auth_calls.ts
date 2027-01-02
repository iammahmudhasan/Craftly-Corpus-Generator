import { clientAddress } from '../_shared/client_address.ts';

/**
 * Questions to Supabase Auth on behalf of a member (docs/decisions/0081). Auth allows each address a number of them,
 * and for Auth they all came from the few addresses of this function: everybody shared one allowance, and a busy
 * morning would have shut the passkeys of all. So we say whose request it is. Auth believes that only from a secret
 * API key, and only when its setting `security_sb_forwarded_for_enabled` is on; else everything is as before.
 */
export interface Side {
  address: string | null;
  /** How long this request may still wait for its turn, in ms. */
  patience: number;
}

export const sideOf = async (req: Request): Promise<Side> => ({ address: await clientAddress(req.headers), patience: 12_000 });

/** SUPABASE_SECRET_KEYS is {"name": "sb_secret_…"}. */
function secretKey(): string | null {
  try {
    const keys: unknown = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    return Object.values(keys as Record<string, unknown>).find((k): k is string => typeof k === 'string' && k.startsWith('sb_secret_')) ?? null;
  } catch {
    return null;
  }
}

const REFUSED_FOR_MS = 10 * 60_000;
let refusedAt = -REFUSED_FOR_MS;

interface Answer {
  status: number;
  // deno-lint-ignore no-explicit-any
  data: any;
}

async function ask(path: string, body: unknown, token: string | null, headers: Record<string, string>): Promise<Answer> {
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1${path}`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

async function askOnce(side: Side, path: string, body: unknown, token: string | null): Promise<Answer> {
  const secret = side.address && Date.now() - refusedAt >= REFUSED_FOR_MS ? secretKey() : null;
  if (secret) {
    const answer = await ask(path, body, token, { apikey: secret, 'Sb-Forwarded-For': side.address! });
    // A refusal of Auth itself has a code. Without one the gateway refused the key, and the question has not reached Auth.
    if (![401, 403].includes(answer.status) || answer.data?.error_code) return answer;
    refusedAt = Date.now();
    console.warn(`[account-verify] the gateway refused the secret key: ${answer.status} ${answer.data?.message ?? ''}`);
  }
  return await ask(path, body, token, { apikey: Deno.env.get('SUPABASE_ANON_KEY') ?? '' });
}

/** Waits a little when it is too much at the moment; the member sees a slower sign-in instead of an error. */
export async function askAuth(side: Side, path: string, body: unknown, token: string | null = null): Promise<Answer> {
  for (let wait = 2_000; ; wait += 2_000) {
    const answer = await askOnce(side, path, body, token);
    // Other limits, such as the emails of an hour, do not pass by waiting.
    if (answer.data?.error_code !== 'over_request_rate_limit' || side.patience < wait) return answer;
    side.patience -= wait;
    await new Promise((done) => setTimeout(done, wait * (0.75 + Math.random() / 4)));
  }
}
