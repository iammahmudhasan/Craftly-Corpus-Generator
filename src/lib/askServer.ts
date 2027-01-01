/**
 * Every question to a server ends: with its answer, or with a clear message after a while (docs/decisions/0071).
 *
 * The browser itself waits for minutes, or for ever when a phone changed networks in between, and a form then
 * says "Saving…" all that time. The limits are longer than the server itself needs in the worst case, so an
 * answer that is still on its way is never cut off.
 */
import { repeatWhenConfirmed } from './confirmIdentity';

/** The database gives up after 45 seconds at most, and may wait 10 for a free connection. */
export const TABLE_LIMIT_MS = 60_000;
/** The platform ends an edge function that has not answered after 150 seconds. */
export const FUNCTION_LIMIT_MS = 160_000;
/** With a file on the way up, or a file as the answer, a slow connection needs its time too. */
export const FILE_LIMIT_MS = 300_000;

export const TOO_LATE = 'The server did not answer in time. Check your connection and try again.';
export const NO_CONNECTION = 'No connection to the server. Check your internet and try again.';

/** How long to wait. null: the archives on their way to storage show their own progress and have their own limit. */
export function answerLimit(url: string, body?: BodyInit | null): number | null {
  const file = body != null && typeof body !== 'string';
  if (url.includes('/storage/v1/')) return file ? null : FILE_LIMIT_MS;
  if (file) return FILE_LIMIT_MS;
  if (url.includes('/functions/v1/')) return FUNCTION_LIMIT_MS;
  if (/\/(rest|auth)\/v1\//.test(url)) return TABLE_LIMIT_MS;
  return FILE_LIMIT_MS;
}

function both(own: AbortSignal | null | undefined, limit: AbortSignal): AbortSignal {
  if (!own) return limit;
  // Without `any` (Safari before 17.4) what the caller asked for comes first.
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([own, limit]) : own;
}

/**
 * `fetch` with a limit, also for the database client. That one shows a failed request as "<name>: <message>", so
 * both are written to be read that way. It would ask a table three times more after a limit that was not its
 * own; the code stops that, or a minute becomes four.
 */
export const limitedFetch: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const ms = answerLimit(url, init?.body);
  if (ms === null) return globalThis.fetch(input, init);
  const limit = AbortSignal.timeout(ms);
  try {
    return await globalThis.fetch(input, { ...init, signal: both(init?.signal, limit) });
  } catch (err) {
    if (limit.aborted && !init?.signal?.aborted) throw Object.assign(new Error(TOO_LATE, { cause: err }), { name: 'Timeout', code: 'ABORT_ERR' });
    if (err instanceof TypeError && url.includes('/rest/v1/')) throw Object.assign(new TypeError(`Check your internet and try again. (${err.message})`, { cause: err }), { name: 'No connection' });
    throw err;
  }
};

/** The limit counts for each of the two tries, not for the time a person needs to find their phone. */
const confirmedFetch = repeatWhenConfirmed(limitedFetch);

/** For calls that show their error to a person: a lost connection is said in words, not as "Failed to fetch". */
export const askServer: typeof fetch = (input, init) =>
  confirmedFetch(input, init).catch((err: unknown) => {
    if (err instanceof TypeError) throw Object.assign(new Error(NO_CONNECTION, { cause: err }), { name: 'NetworkError' });
    throw err;
  });
