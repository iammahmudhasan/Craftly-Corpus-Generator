// Waits and retries when the server says it is busy (upload_load_safety migration).
// A 503 with code storage_busy, queue_full or commit_busy, or any 429, means nothing was
// stored and the same request can be sent again after Retry-After. Other errors return
// at once, so a real rejection is never repeated.

export const BUSY_CODES = new Set(['storage_busy', 'queue_full', 'commit_busy']);
export const BUSY_MAX_TRIES = 24; // about 11 minutes with the 30 s cap: API commits run about 100 a minute

const realSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Milliseconds to wait before retry n (0-based): Retry-After if given, else 2,4,8,16,30 s; plus jitter. */
export function busyWaitMs(retry, retryAfterHeader, bodyRetryAfter, random = Math.random) {
  const given = Number(retryAfterHeader) || Number(bodyRetryAfter) || 0;
  const base = given > 0 ? Math.min(120, given) * 1000 : Math.min(30_000, 2000 * 2 ** retry);
  return Math.round(base * (1 + 0.3 * random()));
}

/**
 * fetch(url, makeInit()) and retry while the server is busy. makeInit builds a fresh
 * init each time (a request body stream can be read only once). Returns the last Response.
 */
export async function fetchWithBusyRetry(fetchImpl, url, makeInit, { maxTries = BUSY_MAX_TRIES, sleep = realSleep, log = console.error } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetchImpl(url, makeInit());
    if (res.status !== 503 && res.status !== 429) return res;
    const body = await res.clone().json().catch(() => ({}));
    const busy = res.status === 429 || BUSY_CODES.has(String(body?.code || ''));
    if (!busy || attempt + 1 >= maxTries) return res;
    const wait = busyWaitMs(attempt, res.headers?.get?.('retry-after'), body?.retry_after_seconds);
    log(`[craftly] Server busy (${body?.code || res.status}); nothing was stored. Retrying in ${Math.round(wait / 1000)} s (${attempt + 1}/${maxTries - 1}).`);
    await sleep(wait);
  }
}
