import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from 'npm:@simplewebauthn/server@14.2.1';
import { type Caller, must, VerifyError } from './context.ts';

const CHALLENGE_MS = 5 * 60_000;
const MAX_PASSKEYS = 10;
const SITE_ORIGINS = ['https://workspace.craftlyrobot.com'];

export interface Site { origin: string; rpId: string }

/** A passkey belongs to one site address. Staging adds its own in PASSKEY_EXTRA_ORIGINS. */
export function siteOf(origin: string | null, extra = Deno.env.get('PASSKEY_EXTRA_ORIGINS') ?? ''): Site {
  const allowed = [...SITE_ORIGINS, ...extra.split(',').map((o) => o.trim()).filter(Boolean)];
  if (!origin || !allowed.includes(origin)) throw new VerifyError(400, 'wrong_site', 'Passkeys work only on the Craftly website.');
  return { origin, rpId: new URL(origin).hostname };
}

const toBase64Url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromBase64Url = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function saveChallenge(c: Caller, kind: 'register' | 'login', challenge: string): Promise<void> {
  must(await c.admin.from('member_passkey_challenges').upsert({
    user_id: c.user.id, kind, challenge, expires_at: new Date(Date.now() + CHALLENGE_MS).toISOString(),
  }));
}

/** Each challenge can be answered once: reading it deletes it. */
async function takeChallenge(c: Caller, kind: 'register' | 'login'): Promise<string> {
  const rows = must(await c.admin.from('member_passkey_challenges').delete().eq('user_id', c.user.id).eq('kind', kind).select('challenge, expires_at'));
  const row = rows?.[0];
  if (!row || Date.parse(row.expires_at) < Date.now()) throw new VerifyError(400, 'expired', 'That took too long. Please try again.');
  return row.challenge;
}

export async function listPasskeys(c: Caller) {
  return must(await c.admin.from('member_passkeys').select('id, name, created_at, last_used_at').eq('user_id', c.user.id).order('created_at')) ?? [];
}

export async function registerOptions(c: Caller, site: Site) {
  const mine = must(await c.admin.from('member_passkeys').select('credential_id, transports').eq('user_id', c.user.id)) ?? [];
  if (mine.length >= MAX_PASSKEYS) throw new VerifyError(400, 'too_many', `An account can have ${MAX_PASSKEYS} passkeys. Remove one first.`);
  const options = await generateRegistrationOptions({
    rpName: 'Craftly',
    rpID: site.rpId,
    userID: new TextEncoder().encode(c.user.id),
    userName: c.user.email ?? 'Craftly member',
    attestationType: 'none',
    excludeCredentials: mine.map((p) => ({ id: p.credential_id, transports: p.transports })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  await saveChallenge(c, 'register', options.challenge);
  return options;
}

export async function registerVerify(c: Caller, site: Site, response: any, name: unknown): Promise<void> {
  const expectedChallenge = await takeChallenge(c, 'register');
  const result = await verifyRegistrationResponse({
    response, expectedChallenge, expectedOrigin: site.origin, expectedRPID: site.rpId, requireUserVerification: true,
  }).catch(() => null);
  if (!result?.verified || !result.registrationInfo) throw new VerifyError(400, 'passkey_refused', 'The passkey could not be checked. Please try again.');
  const { credential } = result.registrationInfo;
  must(await c.admin.from('member_passkeys').insert({
    user_id: c.user.id,
    credential_id: credential.id,
    public_key: toBase64Url(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports ?? [],
    rp_id: site.rpId,
    name: String(name ?? '').trim().slice(0, 60) || 'Passkey',
  }));
}

export async function loginOptions(c: Caller, site: Site) {
  const mine = must(await c.admin.from('member_passkeys').select('credential_id, transports').eq('user_id', c.user.id).eq('rp_id', site.rpId)) ?? [];
  if (!mine.length) throw new VerifyError(404, 'no_passkey', 'Your account has no passkey yet. Sign in with a code, then add one under Account Profile.');
  const options = await generateAuthenticationOptions({
    rpID: site.rpId,
    userVerification: 'required',
    allowCredentials: mine.map((p) => ({ id: p.credential_id, transports: p.transports })),
  });
  await saveChallenge(c, 'login', options.challenge);
  return options;
}

interface StoredPasskey { credential_id: string; public_key: string; counter: number; transports: string[] }

/** The challenge a browser says it answered. Only the signature proves that it did. */
export function answeredChallenge(response: any): string | null {
  try {
    const { challenge } = JSON.parse(new TextDecoder().decode(fromBase64Url(String(response.response.clientDataJSON))));
    return typeof challenge === 'string' ? challenge : null;
  } catch {
    return null;
  }
}

/** Returns the new counter, only if this passkey signed this challenge after a fingerprint, face or PIN check. */
export async function checkAnswer(row: StoredPasskey, site: Site, response: any, expectedChallenge: string): Promise<number> {
  const result = await verifyAuthenticationResponse({
    response, expectedChallenge, expectedOrigin: site.origin, expectedRPID: site.rpId, requireUserVerification: true,
    credential: { id: row.credential_id, publicKey: fromBase64Url(row.public_key), counter: Number(row.counter), transports: row.transports as any },
  }).catch(() => null);
  if (!result?.verified) throw new VerifyError(400, 'passkey_refused', 'That passkey did not work. Try again or use another method.');
  return result.authenticationInfo.newCounter;
}

export async function loginVerify(c: Caller, site: Site, response: any): Promise<void> {
  const expectedChallenge = await takeChallenge(c, 'login');
  const row = must(await c.admin.from('member_passkeys').select('id, credential_id, public_key, counter, transports')
    .eq('user_id', c.user.id).eq('rp_id', site.rpId).eq('credential_id', String(response?.id ?? '')).maybeSingle());
  if (!row) throw new VerifyError(400, 'passkey_refused', 'That passkey did not work. Try again or use another method.');
  const counter = await checkAnswer(row, site, response, expectedChallenge);
  must(await c.admin.from('member_passkeys').update({ counter, last_used_at: new Date().toISOString() }).eq('id', row.id));
}
