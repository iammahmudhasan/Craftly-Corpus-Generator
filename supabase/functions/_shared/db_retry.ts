/**
 * Retry a database read that failed for a transient reason (a statement or lock
 * timeout while the shared-CPU database is briefly busy). One busy moment no longer
 * fails a request in the middle of a bulk download.
 */
export const DB_RETRY_DELAYS_MS = [400, 1200];

// deno-lint-ignore no-explicit-any
export async function retryDbRead<T extends { error: any }>(run: () => PromiseLike<T>, delays = DB_RETRY_DELAYS_MS): Promise<T> {
  let result = await run();
  for (const delay of delays) {
    if (!result.error) break;
    await new Promise((resolve) => setTimeout(resolve, delay));
    result = await run();
  }
  return result;
}
