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

/** Permission state for prompt-update notifications. */
export function usePromptNotifyPermission(): PromptNotifyResult {
  const [permission, setPermission] = useState<PromptNotifyPermission>(() => getPromptNotifyPermission());
  const enable = useCallback(async () => {
    const next = await requestPromptNotifyPermission();
    setPermission(next);
    return next;
  }, []);
  useEffect(() => {
    const sync = () => setPermission(getPromptNotifyPermission());
    window.addEventListener('focus', sync);
    return () => window.removeEventListener('focus', sync);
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
