import {
  SERVER_PAGE_SIZE,
  type ContributorSummary,
  type OversightSummary,
} from './bulkDelete';
import type { CorpusUpload, UserProfile } from '../types/database';

export type UploadsCacheScope = 'admin_all' | 'mine';

export interface CachedUploadsSnapshot {
  version: 2;
  userId: string;
  scope: UploadsCacheScope;
  role: 'admin' | 'contributor';
  cachedAt: number;
  uploads: CorpusUpload[];
  contributors: ContributorSummary[];
  summary: OversightSummary | null;
}

export const UPLOADS_CACHE_KEY_PREFIX = 'craftly_uploads_swr_v2:';
const LEGACY_V1_CACHE_PREFIX = 'craftly_uploads_swr_v1:';
export const DEFAULT_UPLOADS_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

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

export function buildProfileMapFromContributors(
  contributors: ContributorSummary[]
): Map<string, UserProfile> {
  const map = new Map<string, UserProfile>();
  for (const c of contributors) {
    map.set(c.id, {
      id: c.id,
      email: c.email,
      full_name: c.full_name,
      avatar_url: c.avatar_url ?? null,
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

function normalizeCachedSummary(raw: unknown): OversightSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<OversightSummary>;
  if (!s.tab_counts || !s.status_counts || typeof s.filtered_total !== 'number') {
    return null;
  }
  return {
    tab_counts: {
      active: Number(s.tab_counts.active || 0),
      quality_check: Number(s.tab_counts.quality_check || 0),
      training: Number(s.tab_counts.training || 0),
      trashed: Number(s.tab_counts.trashed || 0),
    },
    status_counts: {
      all: Number(s.status_counts.all || 0),
      queued: Number(s.status_counts.queued || 0),
      in_quality_check: Number(s.status_counts.in_quality_check || 0),
      needs_fix: Number(s.status_counts.needs_fix || 0),
      quality_passed: Number(s.status_counts.quality_passed || 0),
      in_training: Number(s.status_counts.in_training || 0),
      completed: Number(s.status_counts.completed || 0),
      failed: Number(s.status_counts.failed || 0),
    },
    filtered_total: Number(s.filtered_total || 0),
    datasets: Array.isArray(s.datasets) ? s.datasets.filter((d): d is string => typeof d === 'string') : [],
  };
}

/**
 * Safely reads a per-user, per-role SWR snapshot (page 1 + O(1) summary counts).
 * Bounded to SERVER_PAGE_SIZE rows so localStorage stays ~40 KB even at 1M+ archives.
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
      parsed.version !== 2 ||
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

    const uploads = (parsed.uploads as CorpusUpload[])
      .slice(0, SERVER_PAGE_SIZE)
      .map((row) =>
        profileMap
          ? {
              ...row,
              uploader_profile: profileMap.get(row.uploaded_by) || null,
            }
          : row
      );

    return {
      version: 2,
      userId,
      scope,
      role: parsed.role === 'admin' ? 'admin' : 'contributor',
      cachedAt: parsed.cachedAt,
      uploads,
      contributors,
      summary: normalizeCachedSummary(parsed.summary),
    };
  } catch {
    return null;
  }
}

/**
 * Persists only the current page-1 slice (up to SERVER_PAGE_SIZE rows) + summary counts
 * so storage stays lightweight regardless of total rows in Postgres (1K or 1M+).
 */
export function writeUploadsSnapshot(
  params: {
    userId: string;
    scope: UploadsCacheScope;
    isAdmin: boolean;
    uploads: CorpusUpload[];
    contributors: ContributorSummary[];
    summary?: OversightSummary | null;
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
    version: 2,
    userId: params.userId,
    scope: params.scope,
    role,
    cachedAt: params.now ?? Date.now(),
    uploads: rows.slice(0, SERVER_PAGE_SIZE).map(compactUploadForCache),
    contributors: params.scope === 'admin_all' ? params.contributors : [],
    summary: params.summary ?? null,
  });

  try {
    store.setItem(key, JSON.stringify(buildPayload(params.uploads)));
    return true;
  } catch {
    clearUploadsSnapshots(undefined, store);
    try {
      store.setItem(key, JSON.stringify(buildPayload(params.uploads.slice(0, 25))));
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Clears cached uploads snapshots (including any legacy v1 entries) on sign-out.
 */
export function clearUploadsSnapshots(
  userId?: string | null,
  storage?: Storage | null
): void {
  const store = getStorage(storage);
  if (!store) return;

  try {
    const keysToRemove: string[] = [];
    const prefixes = userId
      ? [`${UPLOADS_CACHE_KEY_PREFIX}${userId}:`, `${LEGACY_V1_CACHE_PREFIX}${userId}:`]
      : [UPLOADS_CACHE_KEY_PREFIX, LEGACY_V1_CACHE_PREFIX];

    for (let i = 0; i < store.length; i += 1) {
      const k = store.key(i);
      if (k && prefixes.some((p) => k.startsWith(p))) {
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
