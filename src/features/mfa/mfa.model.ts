import type { MfaGate, MfaStatus } from './mfa.types';

export const TOTP_CODE_LENGTH = 6;

/**
 * Every member needs an authenticator: without one they set it up first (once), and after that
 * a new sign-in asks for a code. A verified session (aal2) is not asked again until sign-out.
 * On the password-reset screen only the code is asked: Supabase refuses a new password
 * without it, and someone without an authenticator sets one up after the reset.
 */
export function decideMfaGate(status: MfaStatus, isPasswordRecovery = false): MfaGate {
  if (status.nextLevel === 'aal2' && status.currentLevel !== 'aal2') return 'challenge';
  if (!isPasswordRecovery && !status.factorId) return 'setup';
  return 'none';
}

/** Keeps digits only, at most six: "123 456" -> "123456". */
export function normalizeTotpCode(input: string): string {
  return input.replace(/\D/g, '').slice(0, TOTP_CODE_LENGTH);
}

export function isCompleteTotpCode(code: string): boolean {
  return code.length === TOTP_CODE_LENGTH;
}

/** "JBSW Y3DP EHPK 3PXP" — easier to type into an app. */
export function groupSecret(secret: string): string {
  return secret.replace(/\s+/g, '').replace(/(.{4})(?=.)/g, '$1 ');
}

/** The key as an app expects it: no spaces, upper case. */
export function manualKey(secret: string): string {
  return secret.replace(/\s+/g, '').toUpperCase();
}

/** Plain-language message for a failed verify call. */
export function describeMfaError(err: unknown): string {
  const raw = err instanceof Error ? err.message : err && typeof err === 'object' && 'message' in err ? String((err as { message?: unknown }).message ?? '') : '';
  const lower = raw.toLowerCase();
  if (lower.includes('failed to fetch') || lower.includes('load failed') || lower.includes('networkerror')) return 'No connection to the server.';
  if (lower.includes('invalid') || lower.includes('expired') || lower.includes('code')) {
    return 'That code did not work. Check the time on your phone and enter the newest code.';
  }
  if (lower.includes('rate') || lower.includes('too many')) return 'Too many tries. Wait a minute and try again.';
  return raw || 'Something went wrong. Please try again.';
}
