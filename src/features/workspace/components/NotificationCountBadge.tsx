import React from 'react';
import { badgeLabel } from '../notificationInbox.model';

interface NotificationCountBadgeProps {
  count: number;
  /** `corner` sits on the bell icon (phone); `inline` sits at the end of a sidebar row. */
  placement: 'corner' | 'inline';
  what?: string;
}

/** Red unread count, like a chat app's message count. Renders nothing at 0. */
export const NotificationCountBadge: React.FC<NotificationCountBadgeProps> = ({ count, placement, what = 'unread notification' }) => {
  const label = badgeLabel(count);
  if (!label) return null;
  const position = placement === 'corner' ? 'absolute -right-0.5 -top-0.5 ring-2 ring-white' : 'ml-auto';
  return (
    <span
      className={`${position} inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-red-500 px-1 text-[10.5px] font-semibold leading-none text-white tabular-nums`}
      aria-label={`${count} ${what}${count === 1 ? '' : 's'}`}
    >
      {label}
    </span>
  );
};
