import React from 'react';
import {
  BarChart3,
  CalendarCheck2,
  Database,
  Download,
  Home,
  ListChecks,
} from 'lucide-react';
import { WORKSPACE_NAV_ITEMS, type WorkspaceSection } from '../lib/workspaceNav';

interface WorkspaceSidebarProps {
  activeSection: WorkspaceSection;
  onSelectSection: (section: WorkspaceSection) => void;
  isAdmin: boolean;
  isResolvingProfile: boolean;
}

const SECTION_ICONS: Record<WorkspaceSection, React.FC<{ className?: string }>> = {
  home: Home,
  attendance: CalendarCheck2,
  tasks: ListChecks,
  performance: BarChart3,
  corpus: Database,
};

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  activeSection,
  onSelectSection,
  isAdmin,
  isResolvingProfile,
}) => {
  return (
    <>
      {/* Mobile / Tablet compact horizontal monochrome bar */}
      <nav
        aria-label="Workspace navigation"
        className="lg:hidden mb-5 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xs"
      >
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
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
                    ? 'bg-black text-white font-semibold'
                    : 'text-zinc-600 hover:text-black hover:bg-zinc-50 font-medium'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
          <a
            href="/Craftly-Alphabet-R11.4-Corpus-Generator-Prompt-V22.md"
            download="Craftly-Alphabet-R11.4-Corpus-Generator-Prompt-V22.md"
            className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-[11px] font-medium text-zinc-700 hover:border-black hover:text-black whitespace-nowrap shrink-0 transition-colors"
            title="Download Craftly-Alphabet-R11.4-Corpus-Generator-Prompt-V22.md"
          >
            <Download className="w-3 h-3 shrink-0" />
            <span>Prompt V22</span>
          </a>
        </div>
      </nav>

      {/* Desktop clean sticky black-and-white sidebar panel */}
      <aside
        aria-label="Workspace sidebar"
        className="hidden lg:flex lg:flex-col lg:w-56 xl:w-60 lg:shrink-0 lg:sticky lg:top-20 lg:self-start rounded-xl border border-zinc-200 bg-white p-2.5 shadow-sm"
      >
        <div className="px-2.5 pt-1 pb-2 border-b border-zinc-100 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            Workspace
          </span>
          {!isResolvingProfile && (
            <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded border border-zinc-200 bg-[#FAFAFA] text-zinc-700">
              {isAdmin ? 'Admin' : 'Member'}
            </span>
          )}
        </div>

        <nav className="mt-2 space-y-1">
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
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] text-left transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-black text-white font-semibold'
                    : 'text-zinc-600 hover:text-black hover:bg-zinc-50 font-medium'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-white' : 'text-zinc-500'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-3 pt-3 border-t border-zinc-100">
          <a
            href="/Craftly-Alphabet-R11.4-Corpus-Generator-Prompt-V22.md"
            download="Craftly-Alphabet-R11.4-Corpus-Generator-Prompt-V22.md"
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-zinc-200 hover:border-black hover:bg-zinc-50 text-xs font-medium text-zinc-900 transition-colors"
            title="Download Craftly-Alphabet-R11.4-Corpus-Generator-Prompt-V22.md"
          >
            <Download className="w-3.5 h-3.5 text-black shrink-0" />
            <span className="truncate">Prompt V22 (.md)</span>
          </a>
        </div>
      </aside>
    </>
  );
};
