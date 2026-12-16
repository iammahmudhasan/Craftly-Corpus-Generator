import React from 'react';
import { usePromptUpdateStatus } from '../promptVersion.controller';
import { usePromptNotifyPermission, usePromptUpdateNotifications } from '../promptNotify.controller';
import { usePromptReleaseNote } from '../promptChangelog.controller';
import { usePromptPush } from '../promptPush.controller';

/** App-wide, invisible: keeps this device's push subscription current and notifies while the site is open. */
export const PromptUpdateWatcher: React.FC = () => {
  const { statusKind, activeHash } = usePromptUpdateStatus();
  const { permission } = usePromptNotifyPermission();
  const note = usePromptReleaseNote(statusKind === 'updated' ? activeHash : '');
  const push = usePromptPush(permission, true);
  usePromptUpdateNotifications(statusKind, activeHash, permission, note, push.state === 'on');
  return null;
};
