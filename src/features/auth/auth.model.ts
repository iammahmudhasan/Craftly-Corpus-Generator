import type { User } from '@supabase/supabase-js';
import { isRecoveryCallbackUrl } from '../../lib/authHelpers';
import { decodeJwtPayload } from '../../lib/sessionClock';
import { normalizeDepartmentId } from '../../lib/workspaceDepartments';
import type { DepartmentId, UserProfile, UserRole } from '../../types/database';
import type { ProfileRowRecord } from './auth.types';

/** Normalize raw database/session role strings to the closed UserRole union. */
export function normalizeRole(rawRole: unknown): UserRole {
  return String(rawRole || '').trim().toLowerCase() === 'admin'
    ? 'admin'
    : 'contributor';
}

/** Detect missing Postgres columns so legacy profile queries can degrade gracefully. */
export function isUndefinedColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as { code?: unknown }).code || '').trim();
  const msg = String((err as { message?: unknown }).message || '').toLowerCase();
  return code === '42703' || (msg.includes('column') && msg.includes('does not exist'));
}

/** The database answers nothing before the second step (docs/decisions/0072), so the page does not ask it either. */
export function secondStepDone(session: { access_token: string } | null | undefined): boolean {
  return decodeJwtPayload(session?.access_token)?.aal === 'aal2';
}

/** What the sign-in page says when the server ended the session of this device. */
export function signedOutNotice(profile: Pick<UserProfile, 'role'> | null): string {
  return profile?.role === 'admin' ? 'Admins sign in again every 7 days. Please sign in.' : 'Your sign-in on this device has ended. Please sign in again.';
}

/** Race a promise-like value against a named timeout duration. */
export function withTimeout<T>(
  promise: PromiseLike<T>,
  ms: number,
  label: string
): Promise<T> {
  return Promise.race([
    Promise.resolve(promise),
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error(label)), ms);
    }),
  ]);
}

/** Extract trimmed avatar URL from Supabase user metadata if present. */
export function extractMetaAvatarUrl(sessionUser: User): string | null {
  const raw = sessionUser.user_metadata?.avatar_url;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

/** Build a fallback profile when the database returns no row or errors out. */
export function createFallbackProfile(u: User): UserProfile {
  return {
    id: u.id,
    email: u.email || null,
    full_name: u.user_metadata?.full_name || u.email?.split('@')[0] || 'Member',
    avatar_url: extractMetaAvatarUrl(u),
    role: 'contributor',
    department: 'operations',
    position_title: 'Member',
    is_ceo: false,
    reports_to: null,
    created_at: u.created_at,
  };
}

/** Resolve a full UserProfile object from a raw database row plus auth metadata. */
export function mapProfileRowToUserProfile(
  row: ProfileRowRecord,
  currentUser: User
): {
  profile: UserProfile;
  department: DepartmentId;
  positionTitle: string | null;
  isCeo: boolean;
  reportsTo: string | null;
  phone: string | null;
} {
  const normalizedRole = normalizeRole(row.role);
  const resolvedDepartment = normalizeDepartmentId(row.department);
  const resolvedPositionTitle =
    typeof row.position_title === 'string' && row.position_title.trim()
      ? row.position_title.trim()
      : null;
  const resolvedIsCeo = Boolean(row.is_ceo);
  const resolvedReportsTo =
    typeof row.reports_to === 'string' && row.reports_to.trim()
      ? row.reports_to.trim()
      : null;
  const resolvedPhone =
    typeof row.phone === 'string' && row.phone.trim()
      ? row.phone.trim()
      : typeof currentUser.user_metadata?.phone === 'string' &&
          currentUser.user_metadata.phone.trim()
        ? currentUser.user_metadata.phone.trim()
        : currentUser.phone || null;
  const resolvedName =
    row.full_name ||
    currentUser.user_metadata?.full_name ||
    currentUser.email?.split('@')[0] ||
    'Member';
  const dbAvatarUrl =
    typeof row.avatar_url === 'string' && row.avatar_url.trim()
      ? row.avatar_url.trim()
      : null;
  const resolvedAvatarUrl = dbAvatarUrl ?? extractMetaAvatarUrl(currentUser);

  return {
    profile: {
      id: row.id || currentUser.id,
      email: currentUser.email || null,
      full_name: resolvedName,
      avatar_url: resolvedAvatarUrl,
      role: normalizedRole,
      department: resolvedDepartment,
      position_title: resolvedPositionTitle,
      is_ceo: resolvedIsCeo,
      reports_to: resolvedReportsTo,
      phone: resolvedPhone,
      created_at: currentUser.created_at,
    },
    department: resolvedDepartment,
    positionTitle: resolvedPositionTitle,
    isCeo: resolvedIsCeo,
    reportsTo: resolvedReportsTo,
    phone: resolvedPhone,
  };
}

/** Strip Supabase recovery query/hash tokens from browser history. */
export function clearRecoveryUrlParams(): void {
  if (typeof window === 'undefined') return;
  if (
    isRecoveryCallbackUrl(window.location.href) ||
    window.location.hash ||
    window.location.search.includes('code=')
  ) {
    window.history.replaceState(null, '', window.location.pathname);
  }
}
