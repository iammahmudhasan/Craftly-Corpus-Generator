import React from 'react';
import { Bell, ChevronLeft } from 'lucide-react';
import type { WorkspaceSection } from '../../../../lib/workspaceNav';
import { profileChildTitle } from '../../mobileNav.model';
import { usePromptNotifyPermission } from '../../promptNotify.controller';
import { useUnreadNotificationCount } from '../../notificationInbox.controller';
import { NotificationCountBadge } from '../NotificationCountBadge';

interface MobileTopBarProps {
  activeSection: WorkspaceSection;
  onSelectSection: (section: WorkspaceSection) => void;
}

/** Phone header: wordmark and notifications, or a back button on Profile sub-pages. */
export const MobileTopBar: React.FC<MobileTopBarProps> = ({ activeSection, onSelectSection }) => {
  const childTitle = profileChildTitle(activeSection);
  const onNotifications = activeSection === 'notifications';
  // Work starts with a black cover, and the bar is its upper edge.
  const dark = activeSection === 'work';
  // A dot on the bell until this device answers the notifications question on the Notifications page.
  const askAlerts = usePromptNotifyPermission().permission === 'default';
  // Red count of server notifications not yet seen; opening the Notifications page clears it.
  const unread = useUnreadNotificationCount(true);
  const showCount = unread > 0 && !onNotifications;

  return (
    <header className={`lg:hidden sticky top-0 z-30 border-b pt-[env(safe-area-inset-top)] ${dark ? 'theme-fixed border-transparent bg-ink dark:bg-[#1c1c20]' : 'border-zinc-200/80 bg-white/90 backdrop-blur-md'}`}>
      <div className="flex h-14 items-center justify-between gap-3 px-4">
        {childTitle ? (
          <button
            type="button"
            onClick={() => onSelectSection('menu')}
            className="-ml-2 inline-flex min-w-0 items-center gap-1 rounded-lg py-1.5 pl-1 pr-2 text-black cursor-pointer active:bg-zinc-100"
            aria-label={`${childTitle}, back to Profile`}
          >
            <ChevronLeft className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="truncate text-[16px] font-semibold tracking-tight">{childTitle}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onSelectSection('home')}
            className="flex items-baseline gap-2 select-none cursor-pointer"
          >
            <span className={`font-pacifico text-[22px] leading-none ${dark ? 'text-white' : 'text-black'}`}>Craftly</span>
            <span className={`text-[9.5px] font-medium uppercase tracking-[0.24em] ${dark ? 'text-zinc-400' : 'text-zinc-500'}`}>Workspace</span>
            <span className="sr-only">home</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => onSelectSection('notifications')}
          aria-label={showCount ? `Notifications: ${unread} unread` : askAlerts ? 'Notifications: turn them on for this device' : 'Notifications'}
          aria-current={onNotifications ? 'page' : undefined}
          className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
            onNotifications ? 'bg-ink text-white' : dark ? 'text-white active:bg-zinc-800' : 'text-zinc-700 active:bg-zinc-100'
          }`}
        >
          <Bell className="h-[18px] w-[18px]" />
          {showCount && <NotificationCountBadge count={unread} placement="corner" />}
          {askAlerts && !showCount && !onNotifications && (
            <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white" aria-hidden="true" />
          )}
        </button>
      </div>
    </header>
  );
};
