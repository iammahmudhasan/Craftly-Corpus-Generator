import type { SignupRequest } from './signups.types';

/** Supabase Auth answers a held (banned) account with code user_banned / "User is banned". */
export function isPendingApprovalError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  return e.code === 'user_banned' || /user is banned/i.test(String(e.message ?? ''));
}

export function countPending(rows: readonly SignupRequest[]): number {
  return rows.filter((r) => r.status === 'pending').length;
}

export function pendingIds(rows: readonly SignupRequest[]): string[] {
  return rows.filter((r) => r.status === 'pending').map((r) => r.user_id);
}
