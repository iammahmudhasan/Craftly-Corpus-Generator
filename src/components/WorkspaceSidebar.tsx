import React from 'react';
import {
  Bell,
  Bot,
  ClipboardCheck,
  Headphones,
  KeyRound,
  LogOut,
  Send,
  Settings,
  Users,
} from 'lucide-react';
import {
  visibleNavItems,
  type WorkspacePrimaryNavSection,
  type WorkspaceSection,
} from '../lib/workspaceNav';
import {
  ChatTabIcon,
  DepartmentTabIcon,
  HomeTabIcon,
  WorkTabIcon,
  usePromptNotifyPermission,
  useUnreadNotificationCount,
  NotificationCountBadge,
} from '../features/workspace';
import { UserAvatar } from './UserAvatar';

interface WorkspaceSidebarProps {
  activeSection: WorkspaceSection;
  onSelectSection: (section: WorkspaceSection) => void;
  displayName: string;
  roleTitle: string;
  avatarUrl?: string | null;
  isAdmin: boolean;
  /** Sign-ups waiting for approval (0 for those who cannot approve). */
  waitingSignups: number;
  onSignOut: () => void;
}

type SidebarIcon = React.FC<{ className?: string; active: boolean }>;

/** Lucide icons have no filled state; they ignore `active`. */
const lucide = (Icon: React.FC<{ className?: string; strokeWidth?: number }>): SidebarIcon => ({ className }) => (
  <Icon className={className} strokeWidth={1.75} />
);

const SECTION_ICONS: Record<WorkspacePrimaryNavSection, SidebarIcon> = {
  home: HomeTabIcon,
  work: WorkTabIcon,
  notifications: lucide(Bell),
  chat: ChatTabIcon,
  department: DepartmentTabIcon,
  people: lucide(Users),
  support: lucide(Headphones),
  training: lucide(Settings),
  review: lucide(ClipboardCheck),
  agent: lucide(Bot),
  developer: lucide(KeyRound),
  feedback: lucide(Send),
};

function ProfileAvatarChip({
  name,
  avatarUrl,
  inverted = false,
}: {
  name: string;
  avatarUrl?: string | null;
  inverted?: boolean;
}) {
  return (
    <UserAvatar
      name={name}
      avatarUrl={avatarUrl}
      size="sidebar"
      tone={inverted ? 'inverted' : 'dark'}
      priority
    />
  );
}

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  activeSection,
  onSelectSection,
  displayName,
  roleTitle,
  avatarUrl,
  isAdmin,
  waitingSignups,
  onSignOut,
}) => {
  // Points at the Notifications page until this device answers the notifications question.
  const askAlerts = usePromptNotifyPermission().permission === 'default';
  // Red count of server notifications not yet seen; opening the Notifications page clears it.
  const unread = useUnreadNotificationCount(true);
  return (
    <>
      {/* Desktop (phones use MobileTopBar + MobileTabBar) Full-Height Monochrome Sidebar Matching Reference */}
      <aside
        aria-label="Workspace sidebar"
        className="hidden lg:flex lg:flex-col lg:w-[232px] xl:w-[244px] lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-[#F7F7F7] border-r border-zinc-200/90"
      >
        {/* Top Craftly WORKSPACE Wordmark */}
        <div className="px-5 pt-6 pb-5">
          <div className="flex items-baseline gap-2.5 select-none">
            <span className="font-pacifico text-[26px] leading-none text-black">Craftly</span>
            <span className="text-[11px] font-medium uppercase tracking-[0.22em] text-zinc-700">
              WORKSPACE
            </span>
          </div>
        </div>

        {/* Navigation Links */}
        <nav aria-label="Workspace navigation" className="px-3 flex-1 overflow-y-auto space-y-1">
          {visibleNavItems(isAdmin).map((item) => {
            const Icon = SECTION_ICONS[item.id];
            const isActive = activeSection === item.id;
            const showCount = item.id === 'notifications' && unread > 0 && !isActive;
            const waiting = item.id === 'people' && !isActive ? waitingSignups : 0;
            const showDot = item.id === 'notifications' && askAlerts && !isActive && !showCount;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                aria-current={isActive ? 'page' : undefined}
                title={item.description}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-[13px] text-left transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#09090B] text-white font-medium shadow-xs'
                    : 'text-zinc-700 hover:text-black hover:bg-zinc-200/60 font-medium'
                }`}
              >
                <Icon
                  active={isActive}
                  className={`w-[18px] h-[18px] shrink-0 ${
                    isActive ? 'text-white [--tab-icon-detail:#09090B]' : 'text-zinc-600'
                  }`}
                />
                <span className="truncate">{item.label}</span>
                {showCount && <NotificationCountBadge count={unread} placement="inline" />}
                {waiting > 0 && <NotificationCountBadge count={waiting} placement="inline" what="sign-up" />}
                {showDot && (
                  <span className="ml-auto h-2 w-2 shrink-0 rounded-full bg-red-500" aria-label="Notifications are off on this device" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom User Profile Card triggering Account Profile */}
        <div className="mt-auto px-3 py-3">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => onSelectSection('account')}
              aria-current={activeSection === 'account' ? 'page' : undefined}
              title="Open Account Profile"
              className={`flex-1 flex items-center gap-3 min-w-0 px-2.5 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                activeSection === 'account'
                  ? 'bg-[#09090B] text-white shadow-xs'
                  : 'hover:bg-zinc-200/70 text-black'
              }`}
            >
              <ProfileAvatarChip
                name={displayName}
                avatarUrl={avatarUrl}
                inverted={activeSection === 'account'}
              />
              <div className="min-w-0">
                <p
                  className={`text-[13px] font-semibold leading-tight truncate ${
                    activeSection === 'account' ? 'text-white' : 'text-black'
                  }`}
                >
                  {displayName}
                </p>
                <p
                  className={`text-[11px] leading-tight truncate mt-0.5 ${
                    activeSection === 'account' ? 'text-zinc-300' : 'text-zinc-500'
                  }`}
                >
                  {roleTitle}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={onSignOut}
              title="Sign Out"
              aria-label="Sign Out"
              className="w-7 h-7 rounded-md text-zinc-400 hover:text-black hover:bg-zinc-200/70 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
