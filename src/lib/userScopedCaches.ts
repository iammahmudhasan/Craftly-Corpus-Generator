import { KEY_META_STORAGE_KEY, SHIFT_CACHE_KEY } from './accountProfile';
import { forgetSeen } from './lastSeen';
import { CHAT_CACHE_PREFIX } from './workspaceChat';

/** Written by older versions; only removed now. */
const FEEDBACK_CACHE_KEY = 'craftly_workspace_feedback_cache_v1';

/**
 * Remove localStorage caches whose keys are not scoped to a user id, so the next person
 * to sign in on this browser never sees the previous user's feedback board, shift
 * requests, private-key metadata, the numbers of Home, unit chats or half-written report.
 */
export function clearUserScopedLocalCaches(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  // The locked files of chats kept on this device.
  if (typeof caches !== 'undefined') void caches.delete('craftly-chat-files').catch(() => false);
  try {
    const storage = window.localStorage;
    for (const key of [FEEDBACK_CACHE_KEY, SHIFT_CACHE_KEY, KEY_META_STORAGE_KEY]) {
      storage.removeItem(key);
    }
    window.sessionStorage.removeItem('craftly_report_draft');
    forgetSeen();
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
