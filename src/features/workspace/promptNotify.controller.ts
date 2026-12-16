import { useCallback, useEffect, useState } from 'react';
import type { PromptUpdateStatusKind } from './promptVersion.model';
import { releaseNoteFor } from './promptRelease.constants';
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
  enable: () => Promise<void>;
}

/** Permission state for prompt-update notifications. */
export function usePromptNotifyPermission(): PromptNotifyResult {
  const [permission, setPermission] = useState<PromptNotifyPermission>(() => getPromptNotifyPermission());
  const enable = useCallback(async () => {
    setPermission(await requestPromptNotifyPermission());
  }, []);
  useEffect(() => {
    const sync = () => setPermission(getPromptNotifyPermission());
    window.addEventListener('focus', sync);
    return () => window.removeEventListener('focus', sync);
  }, []);
  return { permission, enable };
}

/** Sends one system notification per new prompt version to contributors who had an older one. */
export function usePromptUpdateNotifications(
  statusKind: PromptUpdateStatusKind,
  activeHash: string,
  permission: PromptNotifyPermission
): void {
  useEffect(() => {
    if (statusKind !== 'updated' || !activeHash || permission !== 'granted') return;
    if (readLastNotifiedHash() === activeHash) return;
    const note = releaseNoteFor(activeHash);
    const body = note
      ? `${note.changes[0]} নতুন prompt download করে তারপর corpus বানান।`
      : 'নতুন Corpus Generator Prompt এসেছে। Download করে তারপর corpus বানান।';
    void showPromptNotification(note?.title ?? 'নতুন প্রম্পট এসেছে', body, `craftly-prompt-${activeHash}`).then(
      (shown) => {
        if (shown) writeLastNotifiedHash(activeHash);
      }
    );
  }, [statusKind, activeHash, permission]);
}
