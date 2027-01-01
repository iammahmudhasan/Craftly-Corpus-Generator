import { repeatWhenConfirmed } from './confirmIdentity';

export const DEFAULT_FETCH_TIMEOUT_MS = 20_000;
export const DEFAULT_RETRY_DELAYS_MS = [400, 1000] as const;

const TRANSIENT_NETWORK_PATTERNS = [
  /failed to fetch/i,
  /networkerror when attempting to fetch resource/i,
  /load failed/i,
  /the internet connection appears to be offline/i,
  /network request failed/i,
  /err_network/i,
  /fetch failed/i,
  /connection reset/i,
  /socket hang up/i,
  /no connection to the server/i,
];

const DATABASE_TIMEOUT_PATTERNS = [
  /canceling statement due to statement timeout/i,
  /\b57014\b/,
  /canceling statement due to lock timeout/i,
  /connection to the database timed out/i,
  /connection terminated/i,
  /statement timeout/i,
  /upstream request timeout/i,
  /gateway time-?out/i,
  /connection timed out/i,
  /\b504\b/,
];

const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 502, 503, 504]);

function extractErrorText(err: unknown): string {
  if (!err) return '';
  if (err instanceof Error) return err.message || '';
  if (typeof err === 'object') {
    const e = err as { message?: unknown; code?: unknown; details?: unknown };
    return [e.code, e.message, e.details].filter(Boolean).map(String).join(' ');
  }
  return String(err);
}

export function isRetryableDatabaseTimeoutError(err: unknown): boolean {
  const text = extractErrorText(err);
  if (!text) return false;
  return DATABASE_TIMEOUT_PATTERNS.some((rx) => rx.test(text));
}

export function isTransientNetworkError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof Error) {
    if (err.name === 'AbortError' || err.name === 'TimeoutError') {
      return true;
    }
    const msg = err.message || '';
    if (TRANSIENT_NETWORK_PATTERNS.some((rx) => rx.test(msg))) {
      return true;
    }
  }
  if (typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message?: unknown }).message || '');
    return TRANSIENT_NETWORK_PATTERNS.some((rx) => rx.test(msg));
  }
  return false;
}

export function formatNetworkAwareError(
  err: unknown,
  fallback: string,
  options: { isOnline?: boolean } = {}
): string {
  const browserOnline =
    options.isOnline ??
    (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
      ? navigator.onLine
      : true);

  if (isRetryableDatabaseTimeoutError(err)) {
    return 'Database query timed out under load. Wait a moment and click Retry.';
  }

  if (err instanceof Error) {
    if (err.name === 'AbortError' || err.name === 'TimeoutError') {
      return 'Request to Supabase timed out after waiting for a response. Please check your connection and retry.';
    }
    if (isTransientNetworkError(err)) {
      if (!browserOnline) {
        return 'Your browser appears to be offline. Reconnect to the internet and click Retry.';
      }
      return 'Network connection interrupted before reaching Supabase (Wi-Fi/VPN switch or idle socket reset). Please check your connection and try again.';
    }
    return err.message || fallback;
  }

  if (err && typeof err === 'object') {
    const e = err as { message?: string; code?: string; details?: string; hint?: string };
    if (e.message && isTransientNetworkError(e)) {
      if (!browserOnline) {
        return 'Your browser appears to be offline. Reconnect to the internet and click Retry.';
      }
      return 'Network connection interrupted before reaching Supabase. Please check your connection and try again.';
    }
    const parts = [
      e.code ? `[${e.code}]` : null,
      e.message || fallback,
      e.details ? `Details: ${e.details}` : null,
      e.hint ? `Hint: ${e.hint}` : null,
    ].filter(Boolean);
    if (parts.length > 0) return parts.join(' — ');
  }

  return fallback;
}

export async function runQueryWithRetry<T>(
  operation: () => Promise<T>,
  options: {
    retries?: number;
    retryDelaysMs?: readonly number[];
    sleepImpl?: (ms: number) => Promise<void>;
  } = {}
): Promise<T> {
  const maxRetries = Math.max(0, Math.floor(options.retries ?? 2));
  const retryDelays = options.retryDelaysMs ?? [500, 1200];
  const doSleep = options.sleepImpl ?? waitMs;

  let lastError: unknown = null;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      const shouldRetry =
        isRetryableDatabaseTimeoutError(err) || isTransientNetworkError(err);
      if (!shouldRetry || attempt >= maxRetries) {
        throw err;
      }
      const delay = retryDelays[Math.min(attempt, retryDelays.length - 1)] ?? 600;
      await doSleep(delay);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Database query failed');
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface FetchRetryOptions {
  retries?: number;
  retryDelaysMs?: readonly number[];
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}

/**
 * Executes a `fetch` call with per-attempt timeout and automatic retry on transient
 * browser network failures (e.g. `Failed to fetch` after sleep/network switch) or 502/503/504 responses.
 */
export const fetchWithNetworkRetry = (url: string, init: RequestInit = {}, options: FetchRetryOptions = {}): Promise<Response> =>
  // Outside the attempts: their limit must not run while a person looks for their code.
  repeatWhenConfirmed((_url, again) => fetchWithAttempts(url, again, options))(url, init);

async function fetchWithAttempts(
  url: string,
  init: RequestInit = {},
  options: FetchRetryOptions = {}
): Promise<Response> {
  const maxRetries = Math.max(0, Math.floor(options.retries ?? 2));
  const retryDelays = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const timeoutMs = Math.max(500, Math.floor(options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS));
  const doFetch = options.fetchImpl ?? fetch;
  const doSleep = options.sleepImpl ?? waitMs;

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    const externalSignal = init.signal;
    const abortFromExternal = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        clearTimeout(timeoutId);
        throw new DOMException('Aborted', 'AbortError');
      }
      externalSignal.addEventListener('abort', abortFromExternal, { once: true });
    }

    try {
      const response = await doFetch(url, {
        ...init,
        signal: controller.signal,
      });

      if (RETRYABLE_HTTP_STATUSES.has(response.status) && attempt < maxRetries) {
        const delay = retryDelays[Math.min(attempt, retryDelays.length - 1)] ?? 500;
        await doSleep(delay);
        continue;
      }

      return response;
    } catch (err) {
      lastError = err;
      const callerAborted = Boolean(externalSignal?.aborted);
      if (callerAborted || !isTransientNetworkError(err) || attempt >= maxRetries) {
        throw err;
      }
      const delay = retryDelays[Math.min(attempt, retryDelays.length - 1)] ?? 500;
      await doSleep(delay);
    } finally {
      clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', abortFromExternal);
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Network request failed');
}
