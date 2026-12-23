/**
 * The last answer to a question, kept on this device, so that a page that is loaded again starts with
 * it and not empty (docs/decisions/0032). For counts only, never for the text of a chat. Signing out
 * removes all of them.
 */
const PREFIX = 'craftly_seen_v1_';

export function lastSeen<T>(name: string, userId: string | null | undefined): T | null {
  if (!userId) return null;
  try {
    return JSON.parse(window.localStorage.getItem(`${PREFIX}${name}_${userId}`) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

export function keepSeen(name: string, userId: string, value: unknown): void {
  try {
    window.localStorage.setItem(`${PREFIX}${name}_${userId}`, JSON.stringify(value));
  } catch {
    // Storage full or closed: the next visit waits for the answer.
  }
}

export function forgetSeen(): void {
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith(PREFIX)) window.localStorage.removeItem(key);
  }
}
