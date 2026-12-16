import React from 'react';
import { usePromptUpdateStatus } from '../promptVersion.controller';
import { usePromptNotifyPermission, usePromptUpdateNotifications } from '../promptNotify.controller';

/** App-wide, invisible: sends the system notification on any page while the site is open. */
export const PromptUpdateWatcher: React.FC = () => {
  const { statusKind, activeHash } = usePromptUpdateStatus();
  const { permission } = usePromptNotifyPermission();
  usePromptUpdateNotifications(statusKind, activeHash, permission);
  return null;
};
