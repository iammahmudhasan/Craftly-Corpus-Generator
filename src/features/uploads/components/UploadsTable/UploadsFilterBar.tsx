import React from 'react';
import { ArrowUpDown, Check, ChevronDown, Search, X } from 'lucide-react';
import type { ContributorSummary, UploadSortOrder } from '../../../../lib/bulkDelete';
import type { StatusFilterOption } from '../../uploadsDisplay.model';
import { ContributorFilterDropdown } from './ContributorFilterDropdown';

export interface UploadsFilterBarProps {
  searchQuery: string;
  onSearchChange: (next: string) => void;
  isAdmin: boolean;
  adminFilterMineOnly: boolean;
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
  sortOrder: UploadSortOrder;
  onToggleSortOrder: () => void;
  statusFilter: string;
  statusFilterOptions: StatusFilterOption[];
  selectedStatusOption: StatusFilterOption;
  isStatusMenuOpen: boolean;
  statusDropdownRef: React.RefObject<HTMLDivElement | null>;
  onToggleStatusMenu: () => void;
  onSelectStatusFilter: (val: string) => void;
  uniqueDatasets: string[];
  datasetFilter: string;
  isDatasetMenuOpen: boolean;
  datasetDropdownRef: React.RefObject<HTMLDivElement | null>;
  onToggleDatasetMenu: () => void;
  onSelectDatasetFilter: (ds: string) => void;
  renderStatusOptionIcon: (value: string) => React.ReactNode;
  renderSelectedContributorAvatar: (selectedContributor: ContributorSummary) => React.ReactNode;
  renderContributorOptionAvatar: (c: ContributorSummary, display: string) => React.ReactNode;
}

export const UploadsFilterBar: React.FC<UploadsFilterBarProps> = ({
  searchQuery,
  onSearchChange,
  isAdmin,
  adminFilterMineOnly,
  contributors,
  contributorFilter,
  selectedContributor,
  contributorSections,
  isContributorMenuOpen,
  contributorDropdownRef,
  onToggleContributorMenu,
  onSelectContributor,
  sortOrder,
  onToggleSortOrder,
  statusFilter,
  statusFilterOptions,
  selectedStatusOption,
  isStatusMenuOpen,
  statusDropdownRef,
  onToggleStatusMenu,
  onSelectStatusFilter,
  uniqueDatasets,
  datasetFilter,
  isDatasetMenuOpen,
  datasetDropdownRef,
  onToggleDatasetMenu,
  onSelectDatasetFilter,
  renderStatusOptionIcon,
  renderSelectedContributorAvatar,
  renderContributorOptionAvatar,
}) => (
  <div className="pt-3.5 border-t border-zinc-100 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
    <div className="relative col-span-2 sm:flex-1 sm:min-w-[240px]">
      <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
      <input
        type="text"
        value={searchQuery}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder="Search contributor, email, ID, file..."
        aria-label="Search contributor, email, ID, or filename"
        className="w-full bg-paper border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg pl-8 pr-7 h-9 sm:h-8 text-xs text-black placeholder-zinc-400 transition-colors"
      />
      {searchQuery && (
        <button
          type="button"
          onClick={() => onSearchChange('')}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-black transition-colors"
          title="Clear search"
          aria-label="Clear search"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>

    {isAdmin && !adminFilterMineOnly && contributors.length > 0 && (
      <ContributorFilterDropdown
        contributors={contributors}
        contributorFilter={contributorFilter}
        selectedContributor={selectedContributor}
        contributorSections={contributorSections}
        isContributorMenuOpen={isContributorMenuOpen}
        contributorDropdownRef={contributorDropdownRef}
        onToggleContributorMenu={onToggleContributorMenu}
        onSelectContributor={onSelectContributor}
        renderSelectedAvatar={renderSelectedContributorAvatar}
        renderOptionAvatar={renderContributorOptionAvatar}
      />
    )}

    <button
      type="button"
      onClick={onToggleSortOrder}
      className="inline-flex items-center justify-center gap-1.5 bg-paper hover:bg-zinc-100 border border-zinc-300 hover:border-black text-zinc-800 hover:text-black rounded-lg px-2.5 h-9 sm:h-8 text-xs font-medium transition-colors shrink-0 whitespace-nowrap"
      title={
        sortOrder === 'desc'
          ? 'Sorted newest first (#N..#1). Click to switch to oldest first.'
          : 'Sorted oldest first (#1..#N). Click to switch to newest first.'
      }
    >
      <ArrowUpDown className="w-3.5 h-3.5 text-zinc-600" />
      <span>{sortOrder === 'desc' ? 'Newest First' : 'Oldest First'}</span>
    </button>

    <div ref={statusDropdownRef} className="relative min-w-0 sm:shrink-0">
      <button
        type="button"
        onClick={onToggleStatusMenu}
        aria-haspopup="listbox"
        aria-expanded={isStatusMenuOpen}
        aria-label={`Filter by status: ${selectedStatusOption.label}`}
        className={`inline-flex w-full sm:w-auto items-center justify-between gap-2 bg-paper hover:bg-zinc-100 border rounded-lg px-2.5 h-9 sm:h-8 text-xs transition-colors sm:min-w-[136px] ${
          isStatusMenuOpen || statusFilter !== 'all'
            ? 'border-black text-black'
            : 'border-zinc-300 text-zinc-800'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          {renderStatusOptionIcon(selectedStatusOption.value)}
          <span className="truncate font-medium">{selectedStatusOption.label}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-zinc-500 shrink-0 transition-transform ${
            isStatusMenuOpen ? 'rotate-180 text-black' : ''
          }`}
        />
      </button>

      {isStatusMenuOpen && (
        <div
          role="listbox"
          aria-label="Status filter options"
          className="absolute right-0 mt-1.5 w-56 rounded-xl bg-white border border-zinc-300 shadow-lg z-30 py-1"
        >
          {statusFilterOptions.map((opt) => {
            const isSelected = statusFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => onSelectStatusFilter(opt.value)}
                className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 hover:bg-zinc-100 transition-colors ${
                  isSelected ? 'bg-zinc-100 font-semibold text-black' : 'text-zinc-800'
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  {isSelected ? (
                    <Check className="w-3.5 h-3.5 text-black shrink-0" />
                  ) : (
                    renderStatusOptionIcon(opt.value)
                  )}
                  <span className="truncate">{opt.label}</span>
                </span>
                <span
                  className={`font-mono text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                    opt.count > 0
                      ? 'bg-zinc-100 text-zinc-800 border border-zinc-200 font-semibold'
                      : 'text-zinc-500'
                  }`}
                >
                  {opt.count}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>

    {uniqueDatasets.length > 1 && (
      <div ref={datasetDropdownRef} className="relative col-span-2 sm:col-span-1 sm:shrink-0">
        <button
          type="button"
          onClick={onToggleDatasetMenu}
          aria-haspopup="listbox"
          aria-expanded={isDatasetMenuOpen}
          aria-label={`Filter by dataset: ${datasetFilter === 'all' ? 'All Datasets' : datasetFilter}`}
          className={`inline-flex w-full sm:w-auto items-center justify-between gap-2 bg-paper hover:bg-zinc-100 border rounded-lg px-2.5 h-9 sm:h-8 text-xs transition-colors sm:min-w-[130px] sm:max-w-[200px] ${
            isDatasetMenuOpen || datasetFilter !== 'all'
              ? 'border-black text-black'
              : 'border-zinc-300 text-zinc-800'
          }`}
        >
          <span className="truncate font-medium">
            {datasetFilter === 'all' ? 'All Datasets' : datasetFilter}
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-zinc-500 shrink-0 transition-transform ${
              isDatasetMenuOpen ? 'rotate-180 text-black' : ''
            }`}
          />
        </button>

        {isDatasetMenuOpen && (
          <div
            role="listbox"
            aria-label="Dataset filter options"
            className="absolute right-0 mt-1.5 w-52 max-h-72 overflow-y-auto rounded-xl bg-white border border-zinc-300 shadow-lg z-30 py-1"
          >
            {['all', ...uniqueDatasets].map((ds) => {
              const isSelected = datasetFilter === ds;
              return (
                <button
                  key={ds}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => onSelectDatasetFilter(ds)}
                  className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-zinc-100 transition-colors ${
                    isSelected ? 'bg-zinc-100 font-semibold text-black' : 'text-zinc-800'
                  }`}
                >
                  {isSelected ? (
                    <Check className="w-3.5 h-3.5 text-black shrink-0" />
                  ) : (
                    <span className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate">{ds === 'all' ? 'All Datasets' : ds}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    )}
  </div>
);
