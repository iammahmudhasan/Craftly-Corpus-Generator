import { generateAuthenticationOptions } from 'npm:@simplewebauthn/server@14.2.1';
import { sessionClaims } from '../_shared/session_aal.ts';
import { askAuth, type Side } from './auth_calls.ts';
import { type Admin, must, type SessionTokens, VerifyError } from './context.ts';
import { answeredChallenge, checkAnswer, fromBase64Url, type Site } from './passkeys.ts';
import { hasServerFactor, verifySession } from './server_factor.ts';
import { challengeTime, newChallenge } from './signin_challenge.ts';

/**
 * Signing in with the passkey alone (docs/decisions/0076). It is two steps in one: the device that holds it, and the
 * fingerprint, face or PIN that the device asked for. Nobody is signed in yet, so nothing is believed but the signature.
 */
const secret = () => Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const refused = () => new VerifyError(400, 'passkey_refused', 'That passkey does not belong to a Craftly account. Sign in with your password.');

/** Names no account: the browser shows the member the passkeys it has for this site. */
export async function signinOptions(site: Site) {
  return await generateAuthenticationOptions({ rpID: site.rpId, userVerification: 'required', challenge: await newChallenge(secret(), site.rpId) });
}

export async function passkeySignin(admin: Admin, side: Side, site: Site, response: any, userAgent: string | null): Promise<SessionTokens> {
  const challenge = answeredChallenge(response);
  const madeAt = challenge && await challengeTime(secret(), site.rpId, fromBase64Url(challenge));
  if (!challenge || !madeAt) throw new VerifyError(400, 'expired', 'That took too long. Please try again.');

  const row = must(await admin.from('member_passkeys').select('id, user_id, credential_id, public_key, counter, transports')
    .eq('rp_id', site.rpId).eq('credential_id', String(response?.id ?? '')).maybeSingle());
  const handle = response?.response?.userHandle;
  if (!row || (handle && new TextDecoder().decode(fromBase64Url(String(handle))) !== row.user_id)) throw refused();
  const counter = await checkAnswer(row, site, response, challenge);

  const first = must(await admin.rpc('take_passkey_signin', { p_passkey: row.id, p_made_at: new Date(madeAt).toISOString(), p_counter: counter }));
  if (!first) throw new VerifyError(400, 'expired', 'That was used already. Please try again.');

  const { data, error } = await admin.auth.admin.getUserById(row.user_id);
  const user = data?.user;
  if (error || !user?.email) throw new Error(`passkey sign-in: no account (${error?.message ?? 'no email'})`);
  // Waiting for approval, or closed: the same words as on the password page (isPendingApprovalError).
  if (user.banned_until && Date.parse(user.banned_until) > Date.now()) throw new VerifyError(403, 'user_banned', 'User is banned');
  // Before the session exists, so a refusal leaves none behind.
  if (!(await hasServerFactor(admin, user))) throw new VerifyError(409, 'not_set_up', 'This passkey is not ready for signing in. Use your password once.');

  const half = await openSession(admin, side, user.email);
  // My Devices names a session by its browser, and for Supabase Auth that was this function.
  const named = await admin.rpc('name_session', { p_user: user.id, p_session: sessionClaims(half.access_token)?.session_id ?? null, p_user_agent: userAgent });
  if (named.error) console.warn('[account-verify] session without a name:', named.error.message);
  try {
    return await verifySession({ admin, user, token: half.access_token, side, verified: false });
  } catch (err) {
    await admin.auth.admin.signOut(half.access_token, 'local').catch(() => undefined);
    throw err;
  }
}

/** Supabase Auth has no "sign this member in". A link of its own, never sent, opened here at once, is the same. */
async function openSession(admin: Admin, side: Side, email: string): Promise<SessionTokens> {
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  const token_hash = link.data?.properties?.hashed_token;
  if (link.error || !token_hash) throw new Error(`passkey sign-in: no link (${link.error?.message ?? 'empty'})`);
  const { status, data: s } = await askAuth(side, '/verify', { type: 'magiclink', token_hash });
  if (status === 429) throw new VerifyError(429, 'rate_limited', 'Too many tries. Wait a few minutes, or sign in with your password.');
  if (status >= 300 || !s?.access_token || !s?.refresh_token) throw new Error(`passkey sign-in: verify ${status} ${s?.msg ?? s?.message ?? ''}`);
  return { access_token: s.access_token, refresh_token: s.refresh_token };
}
