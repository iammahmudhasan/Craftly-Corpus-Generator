import type { User } from '@supabase/supabase-js';
import { normalizeDepartmentId } from '../../lib/workspaceDepartments';
import type { DepartmentId, UserProfile, UserRole } from '../../types/database';
import { PROFILE_CACHE_PREFIX } from './auth.constants';
import { normalizeRole } from './auth.model';
import type { CachedProfilePayload } from './auth.types';

/** Read a previously cached user profile from localStorage for instant UI hydration. */
export function readCachedProfile(u: User): UserProfile | null {
  try {
    const raw = window.localStorage.getItem(`${PROFILE_CACHE_PREFIX}${u.id}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedProfilePayload>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      id: u.id,
      email: u.email || null,
      full_name:
        parsed.full_name ||
        u.user_metadata?.full_name ||
        u.email?.split('@')[0] ||
        'Contributor',
      avatar_url:
        parsed.avatar_url ??
        (typeof u.user_metadata?.avatar_url === 'string'
          ? u.user_metadata.avatar_url
          : null),
      role: normalizeRole(parsed.role),
      department: normalizeDepartmentId(parsed.department),
      position_title:
        typeof parsed.position_title === 'string' && parsed.position_title.trim()
          ? parsed.position_title.trim()
          : null,
      is_ceo: Boolean(parsed.is_ceo),
      reports_to: typeof parsed.reports_to === 'string' ? parsed.reports_to : null,
      phone:
        typeof parsed.phone === 'string' && parsed.phone.trim()
          ? parsed.phone.trim()
          : typeof u.user_metadata?.phone === 'string' &&
              u.user_metadata.phone.trim()
            ? u.user_metadata.phone.trim()
            : u.phone || null,
      created_at: u.created_at,
    };
  } catch {
    return null;
  }
}

/** Persist normalized profile fields to localStorage. */
export function writeCachedProfile(
  userId: string,
  fullName: string | null,
  role: UserRole,
  avatarUrl: string | null = null,
  deptMeta?: {
    department?: DepartmentId;
    position_title?: string | null;
    is_ceo?: boolean;
    reports_to?: string | null;
    phone?: string | null;
  }
): void {
  try {
    const payload: CachedProfilePayload = {
      full_name: fullName,
      avatar_url: avatarUrl,
      role,
      department: deptMeta?.department ?? 'operations',
      position_title: deptMeta?.position_title ?? null,
      is_ceo: Boolean(deptMeta?.is_ceo),
      reports_to: deptMeta?.reports_to ?? null,
      phone: deptMeta?.phone ?? null,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(
      `${PROFILE_CACHE_PREFIX}${userId}`,
      JSON.stringify(payload)
    );
  } catch {
    // Ignore localStorage quota/privacy restrictions
  }
}

/** Remove cached profile metadata for a signed-out user. */
export function clearCachedProfile(userId: string | null | undefined): void {
  if (!userId) return;
  try {
    window.localStorage.removeItem(`${PROFILE_CACHE_PREFIX}${userId}`);
  } catch {
    // Ignore localStorage restrictions
  }
}
