import { clearAvatarCache } from './avatarCache';
import { clearUserScopedLocalCaches } from './userScopedCaches';

/** After a shared computer: everything the workspace kept on this device for one person. */
export async function forgetPerson(userId: string): Promise<void> {
  clearUserScopedLocalCaches();
  for (const key of Object.keys(window.localStorage).filter((k) => k.includes(userId))) window.localStorage.removeItem(key);
  await clearAvatarCache();
  const worker = await navigator.serviceWorker?.getRegistration();
  await (await worker?.pushManager?.getSubscription())?.unsubscribe();
  const { forgetKeys } = await import('../features/chat/crypto/keyStore');
  await forgetKeys(userId);
}
