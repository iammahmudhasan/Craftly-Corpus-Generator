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

/**
 * Whether the loading screen covers everything. The profile loads as soon as the code has passed, and a screen of these
 * steps must stay through that: after the first code come the recovery codes, which are shown once.
 */
export const isGateLoading = (s: { answered: boolean; gate: MfaGate; profileReady: boolean }): boolean =>
  !s.answered || (s.gate === 'none' && !s.profileReady);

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

/** Eight and eight characters, as shown: "A1B2C3D4 e5f6a7b8" -> "a1b2c3d4-e5f6a7b8". */
export function formatRecoveryCode(input: string): string {
  const h = input.toLowerCase().replace(/[^0-9a-f]/g, '').slice(0, 16);
  return h.length > 8 ? `${h.slice(0, 8)}-${h.slice(8)}` : h;
}

export function isCompleteRecoveryCode(code: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{8}$/.test(code);
}

/** The text file a member keeps. */
export function recoveryCodesFile(codes: string[], email: string | null): string {
  return ['Craftly recovery codes', ...(email ? [email] : []), 'Each code signs you in once when your authenticator app is not at hand.', '', ...codes, ''].join('\n');
}

/** Supabase Auth forgets a set-up that is not finished as soon as another code is entered. */
export const SETUP_GONE = 'That QR code has run out, so here is a new one. If Craftly is in the app already, delete it there and scan again.';
export const isSetupGone = (err: unknown): boolean => (err as { code?: unknown } | null)?.code === 'mfa_factor_not_found';

/** Plain-language message for a failed verify call. */
export function describeMfaError(err: unknown): string {
  const raw = err instanceof Error ? err.message : err && typeof err === 'object' && 'message' in err ? String((err as { message?: unknown }).message ?? '') : '';
  const lower = raw.toLowerCase();
  if (lower.includes('failed to fetch') || lower.includes('load failed') || lower.includes('networkerror')) return 'No connection to the server.';
  if (lower.includes('unexpected failure')) return 'That did not work. Close this page and start again.';
  if (lower.includes('ip address')) return 'Your network address keeps changing. Turn off your VPN or switch to another network, then try again.';
  if (lower.includes('invalid') || lower.includes('expired') || lower.includes('code')) {
    return 'That code did not work. Check the time on your phone and enter the newest code.';
  }
  if (lower.includes('rate') || lower.includes('too many')) return 'Too many tries. Wait a minute and try again.';
  return raw || 'Something went wrong. Please try again.';
}
