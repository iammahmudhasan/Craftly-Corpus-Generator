import React from 'react';
import {
  Bell,
  Bot,
  Briefcase,
  Building2,
  Headphones,
  Home,
  LogOut,
  MessageSquare,
  Send,
  Settings,
} from 'lucide-react';
import { WORKSPACE_NAV_ITEMS, type WorkspaceSection } from '../lib/workspaceNav';

interface WorkspaceSidebarProps {
  activeSection: WorkspaceSection;
  onSelectSection: (section: WorkspaceSection) => void;
  displayName: string;
  roleTitle: string;
  avatarUrl?: string | null;
  onSignOut: () => void;
}

const SECTION_ICONS: Record<WorkspaceSection, React.FC<{ className?: string }>> = {
  home: Home,
  work: Briefcase,
  notifications: Bell,
  chat: MessageSquare,
  department: Building2,
  support: Headphones,
  training: Settings,
  agent: Bot,
  feedback: Send,
};

function ProfileAvatarChip({
  name,
  avatarUrl,
}: {
  name: string;
  avatarUrl?: string | null;
}) {
  const [imgFailed, setImgFailed] = React.useState(false);
  const initial = (name.trim().charAt(0) || 'M').toUpperCase();

  return (
    <div className="w-9 h-9 rounded-full bg-[#18181B] text-white text-xs font-semibold flex items-center justify-center shrink-0 overflow-hidden select-none">
      {avatarUrl && !imgFailed ? (
        <img
          src={avatarUrl}
          alt={name}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span>{initial}</span>
      )}
    </div>
  );
}

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  activeSection,
  onSelectSection,
  displayName,
  roleTitle,
  avatarUrl,
  onSignOut,
}) => {
  return (
    <>
      {/* Mobile / Tablet Top Brand + Horizontal Monochrome Nav */}
      <header className="lg:hidden sticky top-0 z-30 w-full bg-[#F7F7F7] border-b border-zinc-200 px-4 pt-3 pb-2.5">
        <div className="flex items-center justify-between gap-3 mb-2.5">
          <div className="flex items-baseline gap-2 select-none min-w-0">
            <span className="font-pacifico text-[22px] leading-none text-black">Craftly</span>
            <span className="text-[10px] font-medium uppercase tracking-[0.22em] text-zinc-700 truncate">
              WORKSPACE
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0 cursor-default select-none">
              <ProfileAvatarChip name={displayName} avatarUrl={avatarUrl} />
              <span className="hidden sm:inline text-xs font-semibold text-black max-w-[120px] truncate">
                {displayName}
              </span>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              title="Sign Out"
              aria-label="Sign Out"
              className="w-8 h-8 rounded-lg border border-zinc-200 bg-white text-zinc-600 hover:text-black hover:border-black transition-colors flex items-center justify-center cursor-pointer shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <nav aria-label="Workspace navigation" className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
          {WORKSPACE_NAV_ITEMS.map((item) => {
            const Icon = SECTION_ICONS[item.id];
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#09090B] text-white font-medium'
                    : 'text-zinc-700 hover:text-black hover:bg-zinc-200/60 font-medium'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* Desktop Full-Height Monochrome Sidebar Matching Reference */}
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
          {WORKSPACE_NAV_ITEMS.map((item) => {
            const Icon = SECTION_ICONS[item.id];
            const isActive = activeSection === item.id;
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
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-white' : 'text-zinc-600'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Bottom User Profile Block (Click actions deferred; Sign Out cleanly separated) */}
        <div className="mt-auto px-4 py-4">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-3 min-w-0 cursor-default select-none">
              <ProfileAvatarChip name={displayName} avatarUrl={avatarUrl} />
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-black leading-tight truncate">
                  {displayName}
                </p>
                <p className="text-[11px] text-zinc-500 leading-tight truncate mt-0.5">
                  {roleTitle}
                </p>
              </div>
            </div>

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
