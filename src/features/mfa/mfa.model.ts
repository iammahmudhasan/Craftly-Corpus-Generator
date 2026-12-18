import type { MfaGate, MfaStatus } from './mfa.types';

export const TOTP_CODE_LENGTH = 6;

/**
 * A user with an authenticator must enter a code on every new sign-in. An admin
 * without one must set it up first: the database grants admin powers only to
 * sessions verified with a second step (aal2).
 */
export function decideMfaGate(status: MfaStatus, isAdmin: boolean): MfaGate {
  if (status.nextLevel === 'aal2' && status.currentLevel !== 'aal2') return 'challenge';
  if (isAdmin && !status.factorId) return 'setup';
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
  if (lower.includes('invalid') || lower.includes('expired') || lower.includes('code')) {
    return 'That code did not work. Check the time on your phone and enter the newest code.';
  }
  if (lower.includes('rate') || lower.includes('too many')) return 'Too many tries. Wait a minute and try again.';
  return raw || 'Something went wrong. Please try again.';
}
