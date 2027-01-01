// Hosted Supabase Auth accepts only authenticator (TOTP) codes as a second step: it has no passkey
// factor and no recovery codes. So the server keeps one authenticator of its own per member. Once
// this function has checked a passkey or a recovery code, it enters that authenticator's code, and
// Supabase Auth issues the verified (aal2) session. Every existing aal2 rule stays as it is.
import { type Caller, must, type SessionTokens, VerifyError } from './context.ts';
import { totpCode } from './totp.ts';

/** The website hides factors with this name (SERVER_FACTOR_NAME in src/features/mfa/mfa.constants.ts). */
export const SERVER_FACTOR_NAME = 'Craftly server';

class AuthCallError extends Error {
  constructor(readonly code: unknown, message: string) {
    super(message);
  }
}

async function authCall(caller: Caller, path: string, body: unknown): Promise<any> {
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1${path}`, {
    method: 'POST',
    headers: { apikey: Deno.env.get('SUPABASE_ANON_KEY') ?? '', Authorization: `Bearer ${caller.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 429) throw new VerifyError(429, 'rate_limited', 'Too many tries. Wait a minute and try again.');
  if (!res.ok) throw new AuthCallError(data?.error_code ?? data?.code, `auth ${path.replace(/[0-9a-f-]{36}/, ':id')} ${res.status}: ${data?.msg ?? data?.message ?? ''}`);
  return data;
}

async function enterCode(caller: Caller, factorId: string, secret: string): Promise<SessionTokens> {
  let s: any;
  // Supabase Auth wants the challenge and its answer from one IP address, and the platform may send
  // two calls of this function from different ones. Then it starts over with a new challenge.
  for (let attempt = 1; !s; attempt++) {
    const challenge = await authCall(caller, `/factors/${factorId}/challenge`, {});
    try {
      s = await authCall(caller, `/factors/${factorId}/verify`, { challenge_id: challenge.id, code: await totpCode(secret) });
    } catch (err) {
      if (attempt >= 4 || !(err instanceof AuthCallError) || err.code !== 'mfa_ip_address_mismatch') throw err;
    }
  }
  if (!s?.access_token || !s?.refresh_token) throw new Error('auth verify returned no session');
  return { access_token: s.access_token, refresh_token: s.refresh_token };
}

async function storedFactor({ admin, user }: Pick<Caller, 'admin' | 'user'>): Promise<{ factor_id: string; secret: string } | null> {
  const row = must(await admin.from('member_server_factors').select('factor_id, secret').eq('user_id', user.id).maybeSingle());
  const live = (user.factors ?? []).some((f) => f.id === row?.factor_id && f.status === 'verified');
  return row && live ? row : null;
}

export const hasServerFactor = async (admin: Caller['admin'], user: Caller['user']): Promise<boolean> => (await storedFactor({ admin, user })) !== null;

/** Turns the caller's password session into a verified one. Call only after a passkey or code was checked. */
export async function verifySession(caller: Caller): Promise<SessionTokens> {
  const factor = await storedFactor(caller);
  if (!factor) throw new VerifyError(409, 'not_set_up', 'This method is not set up for your account. Use your authenticator app.');
  return await enterCode(caller, factor.factor_id, factor.secret);
}

/** Creates the server's authenticator if it is missing. Creating it renews the caller's session. */
export async function ensureServerFactor(caller: Caller): Promise<SessionTokens | null> {
  if (await storedFactor(caller)) return null;
  // Left over from a setup that stopped half-way, or its secret is gone.
  for (const f of (caller.user.factors ?? []).filter((x) => x.friendly_name === SERVER_FACTOR_NAME)) {
    must(await caller.admin.auth.admin.mfa.deleteFactor({ id: f.id, userId: caller.user.id }));
  }
  const factor = await authCall(caller, '/factors', { factor_type: 'totp', friendly_name: SERVER_FACTOR_NAME, issuer: 'Craftly' });
  must(await caller.admin.from('member_server_factors').upsert({
    user_id: caller.user.id, factor_id: factor.id, secret: factor.totp.secret, created_at: new Date().toISOString(),
  }));
  return await enterCode(caller, factor.id, factor.totp.secret);
}
