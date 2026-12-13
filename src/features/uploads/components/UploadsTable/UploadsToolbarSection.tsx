import React from 'react';
import { UserAvatar } from '../../../../components/UserAvatar';
import type { ContributorSummary, OversightSummary, UploadSortOrder, UploadViewScope } from '../../../../lib/bulkDelete';
import type { StatusFilterOption } from '../../uploadsDisplay.model';
import { renderStatusOptionIcon } from './UploadStatusBadges';
import { UploadsFilterBar } from './UploadsFilterBar';
import { UploadsHeaderBar } from './UploadsHeaderBar';
import { UploadsScopeTabs } from './UploadsScopeTabs';

interface UploadsToolbarSectionProps {
  isAdmin: boolean;
  adminFilterMineOnly: boolean;
  canManageTraining: boolean;
  effectiveViewScope: UploadViewScope;
  oversightSummary: OversightSummary;
  filteredTotal: number;
  loading: boolean;
  isRefreshing: boolean;
  downloadAllProgress: { done: number; total: number } | null;
  searchQuery: string;
  contributors: ContributorSummary[];
  contributorFilter: string;
  selectedContributor: ContributorSummary | null;
  contributorSections: {
    key: string;
    label: string;
    items: ContributorSummary[];
    isAdminSection: boolean;
  }[];
  isContributorMenuOpen: boolean;
  contributorDropdownRef: React.RefObject<HTMLDivElement | null>;
  sortOrder: UploadSortOrder;
  statusFilter: string;
  statusFilterOptions: StatusFilterOption[];
  selectedStatusOption: StatusFilterOption;
  isStatusMenuOpen: boolean;
  statusDropdownRef: React.RefObject<HTMLDivElement | null>;
  uniqueDatasets: string[];
  datasetFilter: string;
  isDatasetMenuOpen: boolean;
  datasetDropdownRef: React.RefObject<HTMLDivElement | null>;
  onSwitchViewScope: (scope: UploadViewScope) => void;
  onManualRefresh: () => void;
  onCancelDownloadAll: () => void;
  onDownloadAll: () => void;
  onSearchChange: (next: string) => void;
  onToggleContributorMenu: () => void;
  onSelectContributor: (id: string) => void;
  onToggleSortOrder: () => void;
  onToggleStatusMenu: () => void;
  onSelectStatusFilter: (val: string) => void;
  onToggleDatasetMenu: () => void;
  onSelectDatasetFilter: (ds: string) => void;
}

/**
 * Top header, scope tab bar, and dedicated filter bar section for UploadsTable.
 */
export const UploadsToolbarSection: React.FC<UploadsToolbarSectionProps> = ({
  isAdmin,
  adminFilterMineOnly,
  canManageTraining,
  effectiveViewScope,
  oversightSummary,
  filteredTotal,
  loading,
  isRefreshing,
  downloadAllProgress,
  searchQuery,
  contributors,
  contributorFilter,
  selectedContributor,
  contributorSections,
  isContributorMenuOpen,
  contributorDropdownRef,
  sortOrder,
  statusFilter,
  statusFilterOptions,
  selectedStatusOption,
  isStatusMenuOpen,
  statusDropdownRef,
  uniqueDatasets,
  datasetFilter,
  isDatasetMenuOpen,
  datasetDropdownRef,
  onSwitchViewScope,
  onManualRefresh,
  onCancelDownloadAll,
  onDownloadAll,
  onSearchChange,
  onToggleContributorMenu,
  onSelectContributor,
  onToggleSortOrder,
  onToggleStatusMenu,
  onSelectStatusFilter,
  onToggleDatasetMenu,
  onSelectDatasetFilter,
}) => (
  <div className="mb-5 pb-4 border-b border-zinc-200 space-y-4">
    <UploadsHeaderBar
      effectiveViewScope={effectiveViewScope}
      canManageTraining={canManageTraining}
      filteredTotal={filteredTotal}
      loading={loading}
      isRefreshing={isRefreshing}
      downloadAllProgress={downloadAllProgress}
      onManualRefresh={onManualRefresh}
      onCancelDownloadAll={onCancelDownloadAll}
      onDownloadAll={onDownloadAll}
      scopeTabsSlot={
        isAdmin ? (
          <UploadsScopeTabs
            effectiveViewScope={effectiveViewScope}
            canManageTraining={canManageTraining}
            activeCount={oversightSummary.tab_counts.active}
            qualityCheckCount={oversightSummary.tab_counts.quality_check}
            trainingCount={oversightSummary.tab_counts.training}
            trashedCount={oversightSummary.tab_counts.trashed}
            onSwitchViewScope={onSwitchViewScope}
          />
        ) : null
      }
    />
    <UploadsFilterBar
      searchQuery={searchQuery}
      onSearchChange={onSearchChange}
      isAdmin={isAdmin}
      adminFilterMineOnly={adminFilterMineOnly}
      contributors={contributors}
      contributorFilter={contributorFilter}
      selectedContributor={selectedContributor}
      contributorSections={contributorSections}
      isContributorMenuOpen={isContributorMenuOpen}
      contributorDropdownRef={contributorDropdownRef}
      onToggleContributorMenu={onToggleContributorMenu}
      onSelectContributor={onSelectContributor}
      sortOrder={sortOrder}
      onToggleSortOrder={onToggleSortOrder}
      statusFilter={statusFilter}
      statusFilterOptions={statusFilterOptions}
      selectedStatusOption={selectedStatusOption}
      isStatusMenuOpen={isStatusMenuOpen}
      statusDropdownRef={statusDropdownRef}
      onToggleStatusMenu={onToggleStatusMenu}
      onSelectStatusFilter={onSelectStatusFilter}
      uniqueDatasets={uniqueDatasets}
      datasetFilter={datasetFilter}
      isDatasetMenuOpen={isDatasetMenuOpen}
      datasetDropdownRef={datasetDropdownRef}
      onToggleDatasetMenu={onToggleDatasetMenu}
      onSelectDatasetFilter={onSelectDatasetFilter}
      renderStatusOptionIcon={renderStatusOptionIcon}
      renderSelectedContributorAvatar={(selectedContributor) => (
        <UserAvatar
          name={
            selectedContributor.full_name ||
            selectedContributor.email ||
            `User ${selectedContributor.id.slice(0, 8)}`
          }
          avatarUrl={selectedContributor.avatar_url}
          size="2xs"
          className="ring-1 ring-black/5"
        />
      )}
      renderContributorOptionAvatar={(c, display) => (
        <UserAvatar
          name={display}
          avatarUrl={c.avatar_url}
          size="sm"
          className="ring-1 ring-black/5"
        />
      )}
    />
  </div>
);
