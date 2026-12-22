import { supabase } from '../../lib/supabase';
import type { AssuranceLevel, MfaStatus, TotpEnrollment } from './mfa.types';

const FRIENDLY_NAME = 'Authenticator app';

function level(value: unknown): AssuranceLevel | null {
  return value === 'aal1' || value === 'aal2' ? value : null;
}

/** The session's assurance level and the user's verified authenticator, if any. */
export async function loadMfaStatus(): Promise<MfaStatus> {
  const [aal, factors] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
  ]);
  if (aal.error) throw aal.error;
  if (factors.error) throw factors.error;
  const verified = (factors.data?.totp ?? []).find((f) => f.status === 'verified');
  return {
    currentLevel: level(aal.data?.currentLevel),
    nextLevel: level(aal.data?.nextLevel),
    factorId: verified?.id ?? null,
  };
}

/** Starts a new authenticator setup, removing any earlier setup that was never finished. */
export async function startTotpEnrollment(): Promise<TotpEnrollment> {
  const existing = await supabase.auth.mfa.listFactors();
  if (existing.error) throw existing.error;
  for (const f of existing.data?.all ?? []) {
    if (f.factor_type === 'totp' && f.status !== 'verified') {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: f.id });
      if (error) throw error;
    }
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    issuer: 'Craftly',
    friendlyName: `${FRIENDLY_NAME} ${new Date().toISOString().slice(0, 10)}`,
  });
  if (error) throw error;
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret, uri: data.totp.uri };
}

/** Checks a code from the app; on success the session is upgraded to aal2. */
export async function verifyTotpCode(factorId: string, code: string): Promise<void> {
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) throw error;
}
