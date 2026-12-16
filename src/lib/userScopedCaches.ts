import { KEY_META_STORAGE_KEY, SHIFT_CACHE_KEY } from './accountProfile';
import { CHAT_CACHE_PREFIX } from './workspaceChat';
import { FEEDBACK_CACHE_KEY } from './workspaceFeedback';

/**
 * Remove localStorage caches whose keys are not scoped to a user id, so the next person
 * to sign in on this browser never sees the previous user's feedback board, shift
 * requests, private-key metadata or unit chats.
 */
export function clearUserScopedLocalCaches(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const storage = window.localStorage;
    for (const key of [FEEDBACK_CACHE_KEY, SHIFT_CACHE_KEY, KEY_META_STORAGE_KEY]) {
      storage.removeItem(key);
    }
    const chatKeys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && key.startsWith(CHAT_CACHE_PREFIX)) chatKeys.push(key);
    }
    for (const key of chatKeys) storage.removeItem(key);
  } catch {
    // Ignore storage access errors (privacy mode)
  }
}
