import { SIGNUP_STATE_MESSAGE } from './signups.constants';
import type { SignupRequest, SignupState } from './signups.types';

/** Supabase Auth answers a held (banned) account with code user_banned / "User is banned". */
export function isPendingApprovalError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  return e.code === 'user_banned' || /user is banned/i.test(String(e.message ?? ''));
}

/** The state in an answer of account-signup, or null when it is not one. */
export function readSignupState(answer: unknown): SignupState | null {
  const state = (answer as { state?: unknown } | null)?.state;
  return typeof state === 'string' && Object.keys(SIGNUP_STATE_MESSAGE).includes(state) ? (state as SignupState) : null;
}

export function countPending(rows: readonly SignupRequest[]): number {
  return rows.filter((r) => r.status === 'pending').length;
}

export function pendingIds(rows: readonly SignupRequest[]): string[] {
  return rows.filter((r) => r.status === 'pending').map((r) => r.user_id);
}
