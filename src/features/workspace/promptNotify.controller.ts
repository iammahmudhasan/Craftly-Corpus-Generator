import { useCallback, useEffect, useState } from 'react';
import type { PromptUpdateStatusKind } from './promptVersion.model';
import { releaseNotificationText, type PromptReleaseNote } from './promptChangelog.model';
import {
  PromptNotifyPermission,
  getPromptNotifyPermission,
  readLastNotifiedHash,
  requestPromptNotifyPermission,
  showPromptNotification,
  writeLastNotifiedHash,
} from './promptNotify.service';

export interface PromptNotifyResult {
  permission: PromptNotifyPermission;
  enable: () => Promise<PromptNotifyPermission>;
}

/** Fired after the browser answers, so every bell, dot and card using this hook updates at once. */
const PERMISSION_EVENT = 'craftly:prompt-notify-permission';

/** Permission state for prompt-update notifications. */
export function usePromptNotifyPermission(): PromptNotifyResult {
  const [permission, setPermission] = useState<PromptNotifyPermission>(() => getPromptNotifyPermission());
  const enable = useCallback(async () => {
    const next = await requestPromptNotifyPermission();
    setPermission(next);
    window.dispatchEvent(new Event(PERMISSION_EVENT));
    return next;
  }, []);
  useEffect(() => {
    const sync = () => setPermission(getPromptNotifyPermission());
    window.addEventListener('focus', sync);
    window.addEventListener(PERMISSION_EVENT, sync);
    // Allowed from the address bar or the site settings: no click on this page tells us.
    let status: PermissionStatus | null = null;
    let live = true;
    navigator.permissions?.query({ name: 'notifications' }).then((s) => {
      if (!live) return;
      status = s;
      s.addEventListener?.('change', sync);
    }, () => undefined);
    return () => {
      live = false;
      status?.removeEventListener?.('change', sync);
      window.removeEventListener('focus', sync);
      window.removeEventListener(PERMISSION_EVENT, sync);
    };
  }, []);
  return { permission, enable };
}

/**
 * In-page fallback: one system notification per new prompt version while the site is open.
 * Skipped when Web Push is on, because the server already sends the same notification.
 */
export function usePromptUpdateNotifications(
  statusKind: PromptUpdateStatusKind,
  activeHash: string,
  permission: PromptNotifyPermission,
  note: PromptReleaseNote | null,
  pushActive: boolean
): void {
  useEffect(() => {
    if (statusKind !== 'updated' || !activeHash || permission !== 'granted' || pushActive) return;
    if (readLastNotifiedHash() === activeHash) return;
    const { title, body } = releaseNotificationText(note);
    void showPromptNotification(title, body, `craftly-prompt-${activeHash}`).then((shown) => {
      if (shown) writeLastNotifiedHash(activeHash);
    });
  }, [statusKind, activeHash, permission, note, pushActive]);
}
