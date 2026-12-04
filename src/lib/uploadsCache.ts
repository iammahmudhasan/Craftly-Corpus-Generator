import type { ContributorSummary } from './bulkDelete';
import type { CorpusUpload, UserProfile } from '../types/database';

export type UploadsCacheScope = 'admin_all' | 'mine';

export interface CachedUploadsSnapshot {
  version: 1;
  userId: string;
  scope: UploadsCacheScope;
  role: 'admin' | 'contributor';
  cachedAt: number;
  uploads: CorpusUpload[];
  contributors: ContributorSummary[];
}

export const UPLOADS_CACHE_KEY_PREFIX = 'craftly_uploads_swr_v1:';
export const DEFAULT_UPLOADS_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const FALLBACK_COMPACT_CACHE_ROWS = 400;

function getStorage(storage?: Storage | null): Storage | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function buildUploadsCacheKey(userId: string, scope: UploadsCacheScope): string {
  return `${UPLOADS_CACHE_KEY_PREFIX}${userId}:${scope}`;
}

function buildProfileMapFromContributors(
  contributors: ContributorSummary[]
): Map<string, UserProfile> {
  const map = new Map<string, UserProfile>();
  for (const c of contributors) {
    map.set(c.id, {
      id: c.id,
      email: c.email,
      full_name: c.full_name,
      role: c.role === 'admin' ? 'admin' : 'contributor',
    });
  }
  return map;
}

function compactUploadForCache(upload: CorpusUpload): CorpusUpload {
  // Strip duplicated uploader_profile; reconstructed from contributors on read
  const { uploader_profile: _ignored, ...rest } = upload;
  return rest;
}

/**
 * Safely reads a per-user, per-role SWR snapshot for Corpus Oversight.
 * Never returns admin-scoped cache data when caller is not verified admin.
 */
export function readUploadsSnapshot(
  userId: string | null | undefined,
  scope: UploadsCacheScope,
  isAdmin: boolean,
  options: { storage?: Storage | null; now?: number; maxAgeMs?: number } = {}
): CachedUploadsSnapshot | null {
  if (!userId) return null;
  if (scope === 'admin_all' && !isAdmin) return null;

  const store = getStorage(options.storage);
  if (!store) return null;

  const key = buildUploadsCacheKey(userId, scope);
  try {
    const raw = store.getItem(key);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as Partial<CachedUploadsSnapshot>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.version !== 1 ||
      parsed.userId !== userId ||
      parsed.scope !== scope ||
      !Array.isArray(parsed.uploads) ||
      !Array.isArray(parsed.contributors) ||
      typeof parsed.cachedAt !== 'number'
    ) {
      return null;
    }

    if (scope === 'admin_all' && parsed.role !== 'admin') {
      return null;
    }

    const now = options.now ?? Date.now();
    const maxAgeMs = options.maxAgeMs ?? DEFAULT_UPLOADS_CACHE_MAX_AGE_MS;
    if (now - parsed.cachedAt > maxAgeMs) {
      store.removeItem(key);
      return null;
    }

    const contributors = parsed.contributors as ContributorSummary[];
    const profileMap =
      scope === 'admin_all' ? buildProfileMapFromContributors(contributors) : null;

    const uploads = (parsed.uploads as CorpusUpload[]).map((row) =>
      profileMap
        ? {
            ...row,
            uploader_profile: profileMap.get(row.uploaded_by) || null,
          }
        : row
    );

    return {
      version: 1,
      userId,
      scope,
      role: parsed.role === 'admin' ? 'admin' : 'contributor',
      cachedAt: parsed.cachedAt,
      uploads,
      contributors,
    };
  } catch {
    return null;
  }
}

/**
 * Persists a compact per-user SWR snapshot, gracefully handling Storage quotas.
 */
export function writeUploadsSnapshot(
  params: {
    userId: string;
    scope: UploadsCacheScope;
    isAdmin: boolean;
    uploads: CorpusUpload[];
    contributors: ContributorSummary[];
    now?: number;
  },
  storage?: Storage | null
): boolean {
  if (!params.userId) return false;
  if (params.scope === 'admin_all' && !params.isAdmin) return false;

  const store = getStorage(storage);
  if (!store) return false;

  const key = buildUploadsCacheKey(params.userId, params.scope);
  const role: 'admin' | 'contributor' = params.isAdmin ? 'admin' : 'contributor';
  const buildPayload = (rows: CorpusUpload[]): CachedUploadsSnapshot => ({
    version: 1,
    userId: params.userId,
    scope: params.scope,
    role,
    cachedAt: params.now ?? Date.now(),
    uploads: rows.map(compactUploadForCache),
    contributors: params.scope === 'admin_all' ? params.contributors : [],
  });

  try {
    store.setItem(key, JSON.stringify(buildPayload(params.uploads)));
    return true;
  } catch {
    // Evict older cache entries or trim cached rows if storage quota is tight
    clearUploadsSnapshots(undefined, store);
    try {
      store.setItem(
        key,
        JSON.stringify(buildPayload(params.uploads.slice(0, FALLBACK_COMPACT_CACHE_ROWS)))
      );
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Clears cached uploads snapshots for a specific user or all users on sign-out.
 */
export function clearUploadsSnapshots(
  userId?: string | null,
  storage?: Storage | null
): void {
  const store = getStorage(storage);
  if (!store) return;

  try {
    const keysToRemove: string[] = [];
    const targetPrefix = userId
      ? `${UPLOADS_CACHE_KEY_PREFIX}${userId}:`
      : UPLOADS_CACHE_KEY_PREFIX;

    for (let i = 0; i < store.length; i += 1) {
      const k = store.key(i);
      if (k && k.startsWith(targetPrefix)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      store.removeItem(k);
    }
  } catch {
    // Ignore storage access errors
  }
}
