/** Browser notification access for prompt-update alerts (laptop and phone browsers). */
export type PromptNotifyPermission = 'unsupported' | 'default' | 'granted' | 'denied';

const SW_URL = '/prompt-sw.js';
const LAST_NOTIFIED_KEY = 'craftly.prompt.notifiedHash.v1';

export function getPromptNotifyPermission(): PromptNotifyPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission as PromptNotifyPermission;
}

/** The worker that shows local and push notifications (registered on first use). */
export async function getPromptServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    return (await navigator.serviceWorker.getRegistration(SW_URL)) ?? (await navigator.serviceWorker.register(SW_URL));
  } catch {
    return null;
  }
}

/** Asks the browser for permission and registers the small worker that shows notifications. */
export async function requestPromptNotifyPermission(): Promise<PromptNotifyPermission> {
  if (getPromptNotifyPermission() === 'unsupported') return 'unsupported';
  let result: NotificationPermission;
  try {
    result = await Notification.requestPermission();
  } catch {
    return getPromptNotifyPermission();
  }
  if (result === 'granted') await getPromptServiceWorker();
  return result as PromptNotifyPermission;
}

export function readLastNotifiedHash(): string | null {
  try {
    return window.localStorage.getItem(LAST_NOTIFIED_KEY);
  } catch {
    return null;
  }
}

export function writeLastNotifiedHash(hash: string): void {
  try {
    window.localStorage.setItem(LAST_NOTIFIED_KEY, hash);
  } catch {
    // Private browsing or full storage: worst case the alert repeats once.
  }
}

/** Shows a system notification; phones need the service worker path, desktops can fall back. */
export async function showPromptNotification(title: string, body: string, tag: string): Promise<boolean> {
  if (getPromptNotifyPermission() !== 'granted') return false;
  const options: NotificationOptions = { body, tag, icon: '/craftly-logo.png', badge: '/craftly-badge.png', data: { url: '/' } };
  const reg = await getPromptServiceWorker();
  if (reg) {
    try {
      await reg.showNotification(title, options);
      return true;
    } catch {
      // Fall through to the page-level API.
    }
  }
  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}
