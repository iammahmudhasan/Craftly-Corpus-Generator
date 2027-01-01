import { fetchWithNetworkRetry } from './networkRetry';

const AVATAR_L1_STORAGE_KEY = 'craftly_avatar_l1_v1';
const AVATAR_CACHE_STORAGE_NAME = 'craftly-avatar-cache-v1';
const MAX_L1_ENTRIES = 20;
const MAX_L1_ITEM_CHARS = 180_000;
const MAX_L1_TOTAL_CHARS = 1_800_000;

interface L1AvatarEntry {
  url: string;
  dataUrl: string;
  ts: number;
}

const memoryAvatarCache = new Map<string, string>();
const inFlightWarmups = new Map<string, Promise<string | null>>();

function normalizeUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isLocalDataOrBlobUrl(url: string): boolean {
  return url.startsWith('data:') || url.startsWith('blob:');
}

function readL1Entries(): L1AvatarEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(AVATAR_L1_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is L1AvatarEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as L1AvatarEntry).url === 'string' &&
        typeof (item as L1AvatarEntry).dataUrl === 'string' &&
        (item as L1AvatarEntry).dataUrl.startsWith('data:image/')
    );
  } catch {
    return [];
  }
}

function writeL1Entries(entries: L1AvatarEntry[]): void {
  if (typeof window === 'undefined') return;
  let bounded = [...entries]
    .sort((a, b) => b.ts - a.ts)
    .slice(0, MAX_L1_ENTRIES);

  let totalChars = bounded.reduce((sum, item) => sum + item.dataUrl.length, 0);
  while (bounded.length > 1 && totalChars > MAX_L1_TOTAL_CHARS) {
    const removed = bounded.pop();
    if (removed) {
      totalChars -= removed.dataUrl.length;
    }
  }

  while (bounded.length > 0) {
    try {
      window.localStorage.setItem(AVATAR_L1_STORAGE_KEY, JSON.stringify(bounded));
      return;
    } catch {
      bounded = bounded.slice(0, bounded.length - 1);
    }
  }
}

function saveL1Entry(url: string, dataUrl: string): void {
  if (!dataUrl.startsWith('data:image/') || dataUrl.length > MAX_L1_ITEM_CHARS) {
    return;
  }
  const now = Date.now();
  const next = readL1Entries().filter((e) => e.url !== url);
  next.unshift({ url, dataUrl, ts: now });
  writeL1Entries(next);
}

function blobToDataUrl(blob: Blob): Promise<string | null> {
  if (typeof FileReader === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === 'string' ? reader.result : null);
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

/**
 * Synchronously retrieves a cached `data:`/`blob:` avatar URL if available in memory
 * or localStorage, enabling 0ms instant rendering even on hard refresh (`Cmd+Shift+R`).
 */
export function getInstantAvatarSrc(avatarUrl: string | null | undefined): string | null {
  const normalized = normalizeUrl(avatarUrl);
  if (!normalized) return null;
  if (isLocalDataOrBlobUrl(normalized)) return normalized;

  const memHit = memoryAvatarCache.get(normalized);
  if (memHit) return memHit;

  const entries = readL1Entries();
  const hit = entries.find((entry) => entry.url === normalized);
  if (hit) {
    memoryAvatarCache.set(normalized, hit.dataUrl);
    return hit.dataUrl;
  }

  return null;
}

export function evictAvatarCacheEntry(avatarUrl: string | null | undefined): void {
  const normalized = normalizeUrl(avatarUrl);
  if (!normalized) return;

  const existing = memoryAvatarCache.get(normalized);
  if (existing && existing.startsWith('blob:') && typeof URL !== 'undefined') {
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // Ignore revoke errors
    }
  }
  memoryAvatarCache.delete(normalized);

  const filtered = readL1Entries().filter((entry) => entry.url !== normalized);
  writeL1Entries(filtered);

  if (typeof window !== 'undefined' && 'caches' in window) {
    void window.caches
      .open(AVATAR_CACHE_STORAGE_NAME)
      .then((cache) => cache.delete(normalized))
      .catch(() => {});
  }
}

/**
 * Immediately warms memory, L1 localStorage, and CacheStorage from an uploaded Blob
 * so newly saved avatars require zero extra round-trip fetches.
 */
export async function primeAvatarCacheFromBlob(
  avatarUrl: string | null | undefined,
  blob: Blob
): Promise<string | null> {
  const normalized = normalizeUrl(avatarUrl);
  if (!normalized || isLocalDataOrBlobUrl(normalized)) return null;

  try {
    if (typeof window !== 'undefined' && 'caches' in window) {
      const response = new Response(blob, {
        headers: {
          'Content-Type': blob.type || 'image/webp',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      });
      const cache = await window.caches.open(AVATAR_CACHE_STORAGE_NAME);
      await cache.put(normalized, response);
    }
  } catch {
    // Ignore CacheStorage unavailability
  }

  const dataUrl = await blobToDataUrl(blob);
  if (dataUrl && dataUrl.length <= MAX_L1_ITEM_CHARS) {
    memoryAvatarCache.set(normalized, dataUrl);
    saveL1Entry(normalized, dataUrl);
    return dataUrl;
  }

  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const objectUrl = URL.createObjectURL(blob);
    memoryAvatarCache.set(normalized, objectUrl);
    return objectUrl;
  }

  return null;
}

async function cacheBlobResponse(normalizedUrl: string, blob: Blob): Promise<string | null> {
  if (!blob.type.startsWith('image/') && blob.size === 0) {
    return null;
  }
  const dataUrl = await blobToDataUrl(blob);
  if (dataUrl && dataUrl.length <= MAX_L1_ITEM_CHARS) {
    memoryAvatarCache.set(normalizedUrl, dataUrl);
    saveL1Entry(normalizedUrl, dataUrl);
    return dataUrl;
  }
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const objectUrl = URL.createObjectURL(blob);
    memoryAvatarCache.set(normalizedUrl, objectUrl);
    return objectUrl;
  }
  return null;
}

/**
 * Fetches & caches a remote avatar URL once (deduplicated) into memory + CacheStorage + L1 LRU.
 */
export async function warmAvatarCache(avatarUrl: string | null | undefined): Promise<string | null> {
  const normalized = normalizeUrl(avatarUrl);
  if (!normalized) return null;
  if (isLocalDataOrBlobUrl(normalized)) return normalized;

  const instant = getInstantAvatarSrc(normalized);
  if (instant) return instant;

  const existingInFlight = inFlightWarmups.get(normalized);
  if (existingInFlight) return existingInFlight;

  const task = (async (): Promise<string | null> => {
    try {
      // Check CacheStorage L2 first (survives hard refresh cleanly)
      if (typeof window !== 'undefined' && 'caches' in window) {
        try {
          const cache = await window.caches.open(AVATAR_CACHE_STORAGE_NAME);
          const cachedResponse = await cache.match(normalized);
          if (cachedResponse && cachedResponse.ok) {
            const blob = await cachedResponse.blob();
            const cachedSrc = await cacheBlobResponse(normalized, blob);
            if (cachedSrc) return cachedSrc;
          }
        } catch {
          // Ignore CacheStorage lookup errors
        }
      }

      // Fetch from Storage CDN with automatic retry on transient hard-refresh stalls
      const response = await fetchWithNetworkRetry(
        normalized,
        { mode: 'cors', cache: 'force-cache' },
        { retries: 2, retryDelaysMs: [350, 1000], timeoutMs: 8000 }
      );
      if (!response.ok) return null;

      const blob = await response.blob();
      if (blob.size === 0) return null;

      if (typeof window !== 'undefined' && 'caches' in window) {
        try {
          const cache = await window.caches.open(AVATAR_CACHE_STORAGE_NAME);
          await cache.put(
            normalized,
            new Response(blob, {
              headers: {
                'Content-Type': blob.type || 'image/webp',
                'Cache-Control': 'public, max-age=31536000, immutable',
              },
            })
          );
        } catch {
          // Ignore CacheStorage quota errors
        }
      }

      return await cacheBlobResponse(normalized, blob);
    } catch {
      return null;
    } finally {
      inFlightWarmups.delete(normalized);
    }
  })();

  inFlightWarmups.set(normalized, task);
  return task;
}

export function warmAvatarCacheList(urls: Array<string | null | undefined>): void {
  const unique = new Set<string>();
  for (const raw of urls) {
    const normalized = normalizeUrl(raw);
    if (normalized && !isLocalDataOrBlobUrl(normalized)) {
      unique.add(normalized);
    }
  }
  for (const url of unique) {
    if (!getInstantAvatarSrc(url)) {
      void warmAvatarCache(url);
    }
  }
}

export function buildAvatarRetryUrl(url: string, attempt: number): string {
  if (attempt <= 0 || isLocalDataOrBlobUrl(url)) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}retry=${attempt}`;
}

/** Takes every kept picture off this device. */
export async function clearAvatarCache(): Promise<void> {
  memoryAvatarCache.clear();
  window.localStorage.removeItem(AVATAR_L1_STORAGE_KEY);
  await window.caches?.delete(AVATAR_CACHE_STORAGE_NAME);
}
