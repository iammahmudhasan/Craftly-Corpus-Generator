export const CLOCK_OFFSET_STORAGE_KEY = 'craftly_server_clock_offset_sec';

export interface JwtTimestamps {
  iat?: number;
  exp?: number;
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function decodeBase64UrlToUtf8(segment: string): string | null {
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLen);

    if (typeof atob === 'function') {
      const binary = atob(padded);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      if (typeof TextDecoder !== 'undefined') {
        return new TextDecoder().decode(bytes);
      }
      return binary;
    }

    if (typeof Buffer !== 'undefined') {
      return Buffer.from(padded, 'base64').toString('utf8');
    }
    return null;
  } catch {
    return null;
  }
}

/** What a session token says. Only for showing the right page: the server checks the signature. */
export function decodeJwtPayload(accessToken: unknown): Record<string, unknown> | null {
  if (typeof accessToken !== 'string' || !accessToken) return null;
  const parts = accessToken.split('.');
  if (parts.length < 2) return null;
  const jsonText = decodeBase64UrlToUtf8(parts[1]);
  if (!jsonText) return null;
  try {
    return JSON.parse(jsonText) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function decodeJwtTimestamps(accessToken: unknown): JwtTimestamps | null {
  const payload = decodeJwtPayload(accessToken);
  if (!payload) return null;
  try {
    const iat =
      typeof payload.iat === 'number' && Number.isFinite(payload.iat)
        ? payload.iat
        : undefined;
    const exp =
      typeof payload.exp === 'number' && Number.isFinite(payload.exp)
        ? payload.exp
        : undefined;
    if (iat === undefined && exp === undefined) return null;
    return { iat, exp };
  } catch {
    return null;
  }
}

/**
 * Computes `localNowSec - serverNowSec` from a freshly returned Supabase Auth token payload.
 * When a user's OS clock is skewed ahead/behind real UTC (for example Windows +3h ahead),
 * subtracting `clockOffsetSec` converts local `Date.now()` back into real server UTC seconds.
 */
export function computeClockOffsetSec(
  authPayload: {
    access_token?: unknown;
    expires_in?: unknown;
    expires_at?: unknown;
  },
  localNowMs: number = Date.now(),
  serverDateHeader?: string | null
): number | null {
  const localNowSec = Math.round(localNowMs / 1000);

  if (typeof serverDateHeader === 'string' && serverDateHeader.trim()) {
    const parsedHeaderMs = Date.parse(serverDateHeader);
    if (Number.isFinite(parsedHeaderMs)) {
      return localNowSec - Math.round(parsedHeaderMs / 1000);
    }
  }

  const jwtTimes = decodeJwtTimestamps(authPayload.access_token);
  if (jwtTimes?.iat !== undefined) {
    return localNowSec - Math.round(jwtTimes.iat);
  }

  const expiresIn = Number(authPayload.expires_in);
  const expiresAt = Number(authPayload.expires_at);
  if (
    Number.isFinite(expiresIn) &&
    expiresIn > 0 &&
    Number.isFinite(expiresAt) &&
    expiresAt > 0
  ) {
    const serverNowSec = Math.round(expiresAt - expiresIn);
    return localNowSec - serverNowSec;
  }

  return null;
}

/**
 * Adjusts ONLY the client-side outer `expires_at` metadata field so GoTrueClient evaluates expiry
 * against the local clock consistently with the token's real server lifetime (`access_token` itself
 * is never modified).
 */
export function calibrateSessionExpiryForLocalClock<T extends Record<string, unknown>>(
  sessionLike: T,
  clockOffsetSec: number | null,
  localNowMs: number = Date.now(),
  isFreshMint: boolean = false
): T {
  if (!sessionLike || typeof sessionLike !== 'object') return sessionLike;
  if (typeof sessionLike.access_token !== 'string' || !sessionLike.access_token) {
    return sessionLike;
  }

  const localNowSec = Math.round(localNowMs / 1000);
  const jwtTimes = decodeJwtTimestamps(sessionLike.access_token);

  if (isFreshMint) {
    const expiresIn = Number(sessionLike.expires_in);
    const jwtTtl =
      jwtTimes?.exp !== undefined && jwtTimes?.iat !== undefined
        ? jwtTimes.exp - jwtTimes.iat
        : NaN;
    const ttlSec =
      Number.isFinite(expiresIn) && expiresIn > 0
        ? Math.round(expiresIn)
        : Number.isFinite(jwtTtl) && jwtTtl > 0
          ? Math.round(jwtTtl)
          : null;

    if (ttlSec !== null) {
      return {
        ...sessionLike,
        expires_at: localNowSec + ttlSec,
      };
    }
  }

  if (clockOffsetSec !== null && Number.isFinite(clockOffsetSec) && jwtTimes?.exp !== undefined) {
    const normalizedExp = Math.round(jwtTimes.exp + clockOffsetSec);
    if (sessionLike.expires_at !== normalizedExp) {
      return {
        ...sessionLike,
        expires_at: normalizedExp,
      };
    }
  }

  return sessionLike;
}

export function readStoredClockOffsetSec(storage: StorageLike | null): number | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(CLOCK_OFFSET_STORAGE_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.round(n) : null;
  } catch {
    return null;
  }
}

export function writeStoredClockOffsetSec(storage: StorageLike | null, offsetSec: number): void {
  if (!storage || !Number.isFinite(offsetSec)) return;
  try {
    storage.setItem(CLOCK_OFFSET_STORAGE_KEY, String(Math.round(offsetSec)));
  } catch {
    // Ignore storage quota/privacy restrictions
  }
}

function isSupabaseAuthTokenEndpoint(input: RequestInfo | URL): boolean {
  try {
    const urlStr =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const pathname = new URL(urlStr, 'https://placeholder.local').pathname;
    return /\/auth\/v1\/(token|signup|verify)\/?$/i.test(pathname);
  } catch {
    return false;
  }
}

function extractStorageSessionKey(key: string): boolean {
  return key.startsWith('sb-') && key.endsWith('-auth-token');
}

export function createClockAwareAuthStorage(
  baseStorage: StorageLike,
  getOffsetSec: () => number | null
): StorageLike {
  return {
    getItem(key: string): string | null {
      const raw = baseStorage.getItem(key);
      if (!raw || !extractStorageSessionKey(key)) return raw;
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const offset = getOffsetSec();
        const calibrated = calibrateSessionExpiryForLocalClock(parsed, offset, Date.now(), false);
        return calibrated === parsed ? raw : JSON.stringify(calibrated);
      } catch {
        return raw;
      }
    },
    setItem(key: string, value: string): void {
      if (!extractStorageSessionKey(key)) {
        baseStorage.setItem(key, value);
        return;
      }
      try {
        const parsed = JSON.parse(value) as Record<string, unknown>;
        const offset = getOffsetSec();
        const calibrated = calibrateSessionExpiryForLocalClock(parsed, offset, Date.now(), false);
        baseStorage.setItem(key, calibrated === parsed ? value : JSON.stringify(calibrated));
      } catch {
        baseStorage.setItem(key, value);
      }
    },
    removeItem(key: string): void {
      baseStorage.removeItem(key);
    },
  };
}

export function createClockCalibratedFetch(
  baseFetch: typeof fetch,
  onOffsetCalibrated: (offsetSec: number) => void,
  nowProvider: () => number = () => Date.now()
): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const response = await baseFetch(input, init);
    if (!response.ok || !isSupabaseAuthTokenEndpoint(input)) {
      return response;
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return response;
    }

    try {
      const cloned = response.clone();
      const body = (await cloned.json()) as Record<string, unknown> | null;
      if (!body || typeof body !== 'object' || typeof body.access_token !== 'string') {
        return response;
      }

      const nowMs = nowProvider();
      const offsetSec = computeClockOffsetSec(
        body,
        nowMs,
        response.headers.get('date')
      );
      if (offsetSec !== null) {
        onOffsetCalibrated(offsetSec);
      }

      const calibrated = calibrateSessionExpiryForLocalClock(
        body,
        offsetSec,
        nowMs,
        true
      );
      if (calibrated === body) {
        return response;
      }

      const headers = new Headers(response.headers);
      headers.delete('content-length');
      return new Response(JSON.stringify(calibrated), {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } catch {
      return response;
    }
  };
}
