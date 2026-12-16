import React from 'react';
import { Briefcase, Building2, Home, MessageSquare } from 'lucide-react';
import type { WorkspaceSection } from '../../../../lib/workspaceNav';
import { UserAvatar } from '../../../../components/UserAvatar';
import { MOBILE_TABS, activeMobileTab, type MobileTabId } from '../../mobileNav.model';

interface MobileTabBarProps {
  activeSection: WorkspaceSection;
  onSelectSection: (section: WorkspaceSection) => void;
  displayName: string;
  avatarUrl?: string | null;
}

const TAB_ICONS: Record<Exclude<MobileTabId, 'menu'>, React.FC<{ className?: string; strokeWidth?: number }>> = {
  home: Home,
  work: Briefcase,
  department: Building2,
  chat: MessageSquare,
};

/** Fixed bottom navigation on phones and tablets. */
export const MobileTabBar: React.FC<MobileTabBarProps> = ({ activeSection, onSelectSection, displayName, avatarUrl }) => {
  const current = activeMobileTab(activeSection);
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
                className={`relative flex h-full w-full flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  active ? 'text-black' : 'text-zinc-500 active:text-black'
                }`}
              >
                <span
                  className={`absolute top-0 h-0.5 w-8 rounded-full bg-black transition-opacity ${active ? 'opacity-100' : 'opacity-0'}`}
                  aria-hidden="true"
                />
                {Icon ? (
                  <Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.25 : 1.75} />
                ) : (
                  <span className={`rounded-full ${active ? 'ring-2 ring-black ring-offset-1' : ''}`}>
                    <UserAvatar name={displayName} avatarUrl={avatarUrl} size="xs" tone="dark" />
                  </span>
                )}
                <span className={`text-[10.5px] leading-none ${active ? 'font-semibold' : 'font-medium'}`}>{tab.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};
