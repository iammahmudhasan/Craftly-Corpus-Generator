import React from 'react';
import type { WorkspaceSection } from '../../../../lib/workspaceNav';
import { UserAvatar } from '../../../../components/UserAvatar';
import { useUnreadChatCount } from '../../../chat';
import { NotificationCountBadge } from '../NotificationCountBadge';
import { ChatTabIcon, DepartmentTabIcon, HomeTabIcon, WorkTabIcon, type TabIconProps } from './MobileTabIcons';
import { MOBILE_TABS, activeMobileTab, type MobileTabId } from '../../mobileNav.model';

interface MobileTabBarProps {
  activeSection: WorkspaceSection;
  onSelectSection: (section: WorkspaceSection) => void;
  displayName: string;
  avatarUrl?: string | null;
}

const TAB_ICONS: Record<Exclude<MobileTabId, 'menu'>, React.FC<TabIconProps>> = {
  home: HomeTabIcon,
  work: WorkTabIcon,
  department: DepartmentTabIcon,
  chat: ChatTabIcon,
};

/** Fixed bottom navigation on phones and tablets. */
export const MobileTabBar: React.FC<MobileTabBarProps> = ({ activeSection, onSelectSection, displayName, avatarUrl }) => {
  const current = activeMobileTab(activeSection);
  const unreadChats = useUnreadChatCount();
  return (
    <nav
      aria-label="Workspace navigation"
      className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200/80 bg-white/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto grid h-16 max-w-xl grid-cols-5">
        {MOBILE_TABS.map((tab) => {
          const active = current === tab.id;
          const Icon = tab.id === 'menu' ? null : TAB_ICONS[tab.id];
          return (
            <li key={tab.id}>
              <button
                type="button"
                onClick={() => onSelectSection(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`group flex h-full w-full flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  active ? 'text-black' : 'text-zinc-500'
                }`}
              >
                <span
                  className={`relative flex h-8 w-14 items-center justify-center rounded-full transition-[background-color,transform] duration-200 ease-out motion-reduce:transition-none ${
                    active ? 'bg-zinc-100' : 'bg-transparent group-active:scale-95 group-active:bg-zinc-100/70'
                  }`}
                >
                  {Icon ? (
                    <>
                      <Icon active={active} className="h-6 w-6" />
                      {tab.id === 'chat' && <span className="absolute right-2.5 top-0"><NotificationCountBadge count={unreadChats} placement="corner" what="unread chat" /></span>}
                    </>
                  ) : (
                    <span className={`rounded-full transition-shadow ${active ? 'ring-2 ring-black ring-offset-1 ring-offset-zinc-100' : ''}`}>
                      <UserAvatar name={displayName} avatarUrl={avatarUrl} size="xs" tone="dark" />
                    </span>
                  )}
                </span>
                <span className={`text-[11px] leading-none tracking-[0.01em] ${active ? 'font-semibold' : 'font-medium'}`}>{tab.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};
