import React from 'react';
import { Check, ChevronDown, ShieldCheck, Users } from 'lucide-react';
import { isAdminContributor, type ContributorSummary } from '../../../../lib/bulkDelete';

export interface ContributorFilterDropdownProps {
  contributors: ContributorSummary[];
  contributorFilter: string;
  selectedContributor: ContributorSummary | null;
  contributorSections: Array<{
    key: string;
    label: string;
    items: ContributorSummary[];
    isAdminSection: boolean;
  }>;
  isContributorMenuOpen: boolean;
  contributorDropdownRef: React.RefObject<HTMLDivElement | null>;
  onToggleContributorMenu: () => void;
  onSelectContributor: (id: string) => void;
  renderSelectedAvatar: (selectedContributor: ContributorSummary) => React.ReactNode;
  renderOptionAvatar: (c: ContributorSummary, display: string) => React.ReactNode;
}

export const ContributorFilterDropdown: React.FC<ContributorFilterDropdownProps> = ({
  contributors,
  contributorFilter,
  selectedContributor,
  contributorSections,
  isContributorMenuOpen,
  contributorDropdownRef,
  onToggleContributorMenu,
  onSelectContributor,
  renderSelectedAvatar,
  renderOptionAvatar,
}) => (
  <div ref={contributorDropdownRef} className="relative col-span-2 sm:col-span-1 sm:shrink-0">
    <button
      type="button"
      onClick={onToggleContributorMenu}
      aria-haspopup="listbox"
      aria-expanded={isContributorMenuOpen}
      className="inline-flex items-center justify-between gap-2 bg-paper hover:bg-zinc-100 border border-zinc-300 focus:border-black focus:outline-none text-zinc-800 rounded-lg px-2.5 h-9 sm:h-8 text-xs transition-colors w-full sm:w-auto sm:min-w-[200px] sm:max-w-[280px]"
    >
      <span className="sr-only">Filter by contributor: </span>
      <span className="inline-flex items-center gap-2 min-w-0">
        {selectedContributor ? (
          renderSelectedAvatar(selectedContributor)
        ) : (
          <Users className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
        )}
        <span className="truncate font-medium text-zinc-900">
          {selectedContributor
            ? selectedContributor.full_name ||
              selectedContributor.email ||
              `User ${selectedContributor.id.slice(0, 8)}`
            : `All Members (${contributors.length})`}
        </span>
        {selectedContributor && isAdminContributor(selectedContributor) && (
          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase tracking-wider bg-black text-white shrink-0">
            Lead
          </span>
        )}
      </span>
      <ChevronDown
        className={`w-3.5 h-3.5 text-zinc-500 shrink-0 transition-transform ${
          isContributorMenuOpen ? 'rotate-180' : ''
        }`}
      />
    </button>

    {isContributorMenuOpen && (
      <div
        role="listbox"
        aria-label="Contributor and admin filter options"
        className="absolute left-0 mt-1.5 w-[360px] max-w-[calc(100vw-2rem)] max-h-80 overflow-y-auto rounded-xl bg-white border border-zinc-300 shadow-lg z-30 py-1"
      >
        <button
          type="button"
          role="option"
          aria-selected={contributorFilter === 'all'}
          onClick={() => onSelectContributor('all')}
          className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-zinc-100 transition-colors ${
            contributorFilter === 'all' ? 'bg-zinc-100 font-semibold text-black' : 'text-zinc-800'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {contributorFilter === 'all' ? (
              <Check className="w-3.5 h-3.5 text-black shrink-0" />
            ) : (
              <span className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>All Members</span>
          </span>
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-zinc-200/80 text-zinc-800 shrink-0">
            {contributors.length}
          </span>
        </button>

        {contributorSections.map((section) => (
          <div key={section.key} className="mt-1">
            <div className="px-3 py-1.5 bg-zinc-50 border-y border-zinc-200 flex items-center justify-between text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-500">
              <span className="inline-flex items-center gap-1.5">
                {section.isAdminSection && <ShieldCheck className="w-3 h-3 text-zinc-700" />}
                <span>{section.label}</span>
              </span>
              <span>{section.items.length}</span>
            </div>
            <div className="divide-y divide-zinc-100">
              {section.items.map((c) => {
                const display = c.full_name || c.email || `User ${c.id.slice(0, 8)}`;
                const showEmailSubline = Boolean(c.email && c.full_name && c.email !== display);
                const isSelected = contributorFilter === c.id;
                const rowIsAdmin = isAdminContributor(c);

                return (
                  <button
                    key={c.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => onSelectContributor(c.id)}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-zinc-100 transition-colors ${
                      isSelected ? 'bg-zinc-100/90 text-black' : 'text-zinc-800'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isSelected ? (
                        <Check className="w-3.5 h-3.5 text-black shrink-0" />
                      ) : (
                        <span className="w-3.5 h-3.5 shrink-0" />
                      )}
                      {renderOptionAvatar(c, display)}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`truncate ${
                              isSelected ? 'font-semibold text-black' : 'font-medium text-zinc-900'
                            }`}
                          >
                            {display}
                          </span>
                          {rowIsAdmin && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase tracking-wider bg-zinc-900 text-white shrink-0">
                              Lead
                            </span>
                          )}
                        </div>
                        {showEmailSubline && (
                          <div className="text-[10px] font-mono text-zinc-500 truncate">
                            {c.email}
                          </div>
                        )}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                        c.upload_count > 0
                          ? 'bg-zinc-100 text-zinc-800 border border-zinc-200 font-semibold'
                          : 'text-zinc-500'
                      }`}
                    >
                      {c.upload_count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    )}
  </div>
);
