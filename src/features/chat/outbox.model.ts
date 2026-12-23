/** About two minutes in all. After that the message says that it was not sent. */
export const WAITS_MS = [800, 2_000, 4_000, 8_000, 15_000, 30_000, 60_000];

/** The connection failed, not the message: worth another try. */
export function isLost(err: unknown): boolean {
  const { code, message } = (err ?? {}) as { code?: string; message?: string };
  if (code) return /^(PGRST00\d|57014|57P0\d|08\w{3}|53\w{3})$/.test(code);
  return /failed to fetch|network|load failed|time(d )?\s?-?out|connection|gateway|unavailable/i.test(message ?? '');
}
