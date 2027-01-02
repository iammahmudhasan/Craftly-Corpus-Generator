import { supabase } from '../../lib/supabase';
import { SERVER_FACTOR_NAME } from './mfa.constants';
import type { AssuranceLevel, MfaStatus, TotpEnrollment } from './mfa.types';

const FRIENDLY_NAME = 'Authenticator app';

function level(value: unknown): AssuranceLevel | null {
  return value === 'aal1' || value === 'aal2' ? value : null;
}

function ownAuthenticators<T extends { status: string; friendly_name?: string }>(totp: T[]): T[] {
  return totp.filter((f) => f.status === 'verified' && f.friendly_name !== SERVER_FACTOR_NAME);
}

/**
 * The same from the session this device keeps, without asking the server, for somebody who has passed the second step.
 * The page only decides what to show: the database reads the level from the signed session wherever it matters.
 */
export async function keptMfaStatus(): Promise<MfaStatus | null> {
  const [aal, kept] = await Promise.all([supabase.auth.mfa.getAuthenticatorAssuranceLevel(), supabase.auth.getSession()]);
  const factors = kept.data.session?.user.factors?.filter((f) => f.factor_type === 'totp') ?? [];
  if (aal.error || !factors.length) return null;
  return { currentLevel: level(aal.data?.currentLevel), nextLevel: level(aal.data?.nextLevel), factorId: ownAuthenticators(factors)[0]?.id ?? null };
}

/** The session's assurance level and the user's verified authenticator, if any. */
export async function loadMfaStatus(): Promise<MfaStatus> {
  const [aal, factors] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
  ]);
  if (aal.error) throw aal.error;
  if (factors.error) throw factors.error;
  const verified = ownAuthenticators(factors.data?.totp ?? [])[0];
  return {
    currentLevel: level(aal.data?.currentLevel),
    nextLevel: level(aal.data?.nextLevel),
    factorId: verified?.id ?? null,
  };
}

/** The authenticator whose code confirms an action. From the server: what this device keeps may name an app that was replaced, here or on another device. */
export const ownFactorId = async (): Promise<string | null> => (await loadMfaStatus()).factorId;

/** After a code or a passkey the session has a new token. */
export const currentToken = async (): Promise<string | null> => (await supabase.auth.getSession()).data.session?.access_token ?? null;

/**
 * Another authenticator needs a second step of the last 15 minutes (docs/decisions/0082). The question for it comes
 * before the QR code; without an answer this throws. The first one of an account needs nothing.
 */
export async function askBeforeNewAuthenticator(): Promise<void> {
  const aal = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal.error) throw aal.error;
  if (aal.data?.currentLevel !== 'aal2') return;
  const { error } = await supabase.rpc('before_new_authenticator');
  if (error) throw error;
}

/** Starts a new authenticator setup, removing any earlier setup that was never finished. */
export async function startTotpEnrollment(): Promise<TotpEnrollment> {
  const existing = await supabase.auth.mfa.listFactors();
  if (existing.error) throw existing.error;
  for (const f of existing.data?.all ?? []) {
    if (f.factor_type === 'totp' && f.status !== 'verified' && f.friendly_name !== SERVER_FACTOR_NAME) {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: f.id });
      if (error) throw error;
    }
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    issuer: 'Craftly',
    // Names must be unique per account, also when an app is replaced on the same day.
    friendlyName: `${FRIENDLY_NAME} ${new Date().toISOString().slice(0, 19)}`,
  });
  if (error) throw error;
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret, uri: data.totp.uri };
}

/** Checks a code from the app; on success the session is upgraded to aal2. */
export async function verifyTotpCode(factorId: string, code: string): Promise<void> {
  // Supabase wants the challenge and its answer from one IP address. A VPN or a phone switching
  // networks can change it in between, so that case starts over with a new challenge.
  // Many members behind one address (an office, a mobile network) share a limit of tries a minute.
  // Then the code waits its turn; it stays valid for about a minute.
  let waits = 0;
  for (let attempt = 1; ; attempt++) {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (!error) return;
    if (error.status === 429 && waits < 3) {
      waits += 1;
      attempt -= 1;
      await new Promise((resolve) => setTimeout(resolve, 5_000 + Math.random() * 8_000));
      continue;
    }
    if (error.code !== 'mfa_ip_address_mismatch' || attempt >= 4) throw error;
  }
}

/** After a new authenticator is set up, the member's earlier ones stop working. */
export async function removeOtherAuthenticators(keepFactorId: string): Promise<void> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  for (const f of ownAuthenticators(data?.totp ?? [])) {
    if (f.id === keepFactorId) continue;
    const removed = await supabase.auth.mfa.unenroll({ factorId: f.id });
    if (removed.error) throw removed.error;
  }
}
