import React, { useMemo, useCallback, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { computeSequentialSerialMap, sortUploadsForDisplay } from '../lib/bulkDelete';
import { useAuditWorkbenchController } from '../features/uploads/useAuditWorkbenchController';
import { TrainingGuideModal } from '../features/uploads/components/UploadsTable/TrainingGuideModal';
import { UploadsToolbarSection } from '../features/uploads/components/UploadsTable/UploadsToolbarSection';
import { UploadsOversightPanels } from '../features/uploads/components/UploadsTable/UploadsOversightPanels';
import { UploadsTableGrid } from '../features/uploads/components/UploadsTable/UploadsTableGrid';
import {
  computeSelectedContributorBreakdown,
  formatCorpusDownloadFilename,
  mapTrainingOptimisticUploadRow,
} from '../features/uploads/uploadsDerived.model';
import { useUploadsDataController } from '../features/uploads/useUploadsDataController';
import { useUploadsDerivedState } from '../features/uploads/useUploadsDerivedState';
import { useUploadsTableViewport } from '../features/uploads/useUploadsTableViewport';
import {
  RowStatusPopoverPortal,
  UploadsTablePaginationFooter,
} from '../features/uploads/components/UploadsTable/UploadsTableExtras';
import { useUploadsBulkController } from '../features/uploads/useUploadsBulkController';
import { useUploadsDownloadController } from '../features/uploads/useUploadsDownloadController';
import { DEFAULT_BULK_TOOLBAR_LABELS } from '../features/uploads/uploadsBulk.types';
import { PermanentDeleteModal } from '../features/uploads/components/UploadsTable/UploadsBulkBannersAndModal';
import { ROW_STATUS_OPTIONS } from '../features/uploads/uploadRow.model';
import { drainRemainingSerialStorageAlignment } from '../features/uploads/uploadRow.service';
import { renderStatusOptionIcon } from '../features/uploads/components/UploadsTable/UploadStatusBadges';

interface UploadsTableProps {
  adminFilterMineOnly?: boolean;
  refreshTrigger?: number;
}

export const UploadsTable = React.memo<UploadsTableProps>(function UploadsTable({
  adminFilterMineOnly = false,
  refreshTrigger = 0,
}) {
  const { user, profile, session, isProfileLoading } = useAuth();
  const isResolvingProfile = isProfileLoading && !profile;
  const isAdmin = !isResolvingProfile && String(profile?.role || '').trim().toLowerCase() === 'admin';
  const canManageTraining = Boolean(isAdmin && !adminFilterMineOnly);
  const currentUserId = user?.id ?? null;

  const dataCtrl = useUploadsDataController({
    currentUserId,
    userEmail: user?.email ?? null,
    profile,
    accessToken: session?.access_token ?? null,
    isResolvingProfile,
    isAdmin,
    canManageTraining,
    adminFilterMineOnly,
    refreshTrigger,
  });

  // Any filter change alters which archives are visible, so a bulk trash/delete must never
  // act on rows selected under the previous filter.
  const { setMatchingSelectionHint, setSelectedIds } = dataCtrl;
  const clearSelectionForFilterChange = useCallback(() => {
    setMatchingSelectionHint(null);
    setSelectedIds(new Set());
  }, [setMatchingSelectionHint, setSelectedIds]);
  useEffect(() => {
    clearSelectionForFilterChange();
  }, [adminFilterMineOnly, clearSelectionForFilterChange]);

  const derived = useUploadsDerivedState({
    uploads: dataCtrl.uploads,
    oversightSummary: dataCtrl.oversightSummary,
    contributors: dataCtrl.contributors,
    currentUserId,
    profile,
    canManageTraining,
    contributorFilter: dataCtrl.contributorFilter,
    statusFilter: dataCtrl.statusFilter,
    datasetFilter: dataCtrl.datasetFilter,
    deferredSearchQuery: dataCtrl.deferredSearchQuery,
    sortOrder: dataCtrl.sortOrder,
    currentPage: dataCtrl.currentPage,
  });

  const viewport = useUploadsTableViewport({
    uploads: dataCtrl.uploads,
    filteredTotal: derived.filteredTotal,
    selectedIds: dataCtrl.selectedIds,
    setSelectedIds: dataCtrl.setSelectedIds,
    isSelectingAllMatching: dataCtrl.isSelectingAllMatching,
    setIsSelectingAllMatching: dataCtrl.setIsSelectingAllMatching,
    setMatchingSelectionHint: dataCtrl.setMatchingSelectionHint,
    setErrorMessage: dataCtrl.setErrorMessage,
    isAdmin,
    canManageTraining,
    adminFilterMineOnly,
    effectiveViewScope: dataCtrl.effectiveViewScope,
    contributorFilter: dataCtrl.contributorFilter,
    statusFilter: dataCtrl.statusFilter,
    datasetFilter: dataCtrl.datasetFilter,
    deferredSearchQuery: dataCtrl.deferredSearchQuery,
    matchingContributorIds: dataCtrl.matchingContributorIds,
    sortOrder: dataCtrl.sortOrder,
    currentPage: dataCtrl.currentPage,
    setCurrentPage: dataCtrl.setCurrentPage,
    setViewScope: dataCtrl.setViewScope,
  });

  const bulkCtrl = useUploadsBulkController({
    isAdmin,
    canManageTraining,
    userId: user?.id,
    selectedIds: dataCtrl.selectedIds,
    setUploads: dataCtrl.setUploads,
    setSelectedIds: dataCtrl.setSelectedIds,
    fetchUploads: dataCtrl.fetchUploads,
    onError: dataCtrl.setErrorMessage,
    onSuccess: dataCtrl.setDeleteSuccessMessage,
    drainSerialAlignment: drainRemainingSerialStorageAlignment,
    mapTrainingOptimisticRow: mapTrainingOptimisticUploadRow,
  });

  const formatDownloadFilename = useCallback(
    (corpusSeq: number | null, originalFilename: string) =>
      formatCorpusDownloadFilename(canManageTraining, corpusSeq, originalFilename),
    [canManageTraining]
  );

  const downloadCtrl = useUploadsDownloadController({
    isAdmin,
    userId: user?.id,
    canManageTraining,
    filteredTotal: derived.filteredTotal,
    currentPage: dataCtrl.currentPage,
    uploads: dataCtrl.uploads,
    effectiveViewScope: dataCtrl.effectiveViewScope,
    adminFilterMineOnly,
    contributorFilter: dataCtrl.contributorFilter,
    statusFilter: dataCtrl.statusFilter,
    datasetFilter: dataCtrl.datasetFilter,
    deferredSearchQuery: dataCtrl.deferredSearchQuery,
    searchQuery: dataCtrl.searchQuery,
    matchingContributorIds: dataCtrl.matchingContributorIds,
    sortArchives: sortUploadsForDisplay,
    computeArchiveSerialMap: computeSequentialSerialMap,
    formatDownloadFilename,
    fetchUploads: dataCtrl.fetchUploads,
    onError: dataCtrl.setErrorMessage,
  });

  const selectedContributorBreakdown = useMemo(
    () =>
      computeSelectedContributorBreakdown(
        bulkCtrl.pendingPermanentDeleteIds,
        dataCtrl.uploads,
        derived.uploadDisplayById
      ),
    [bulkCtrl.pendingPermanentDeleteIds, dataCtrl.uploads, derived.uploadDisplayById]
  );

  const workbench = useAuditWorkbenchController({
    canManageTraining,
    effectiveViewScope: dataCtrl.effectiveViewScope,
    qualityCheckCount: dataCtrl.oversightSummary.tab_counts.quality_check,
    selectedContributorLabel:
      derived.selectedContributor?.full_name || derived.selectedContributor?.email || null,
    onError: dataCtrl.setErrorMessage,
    onSuccess: dataCtrl.setDeleteSuccessMessage,
  });

  return (
    <div className="w-full bg-white border border-zinc-200 rounded-2xl p-4 sm:p-6 shadow-sm">
      <UploadsToolbarSection
        isAdmin={isAdmin}
        adminFilterMineOnly={adminFilterMineOnly}
        canManageTraining={canManageTraining}
        effectiveViewScope={dataCtrl.effectiveViewScope}
        oversightSummary={dataCtrl.oversightSummary}
        filteredTotal={derived.filteredTotal}
        loading={dataCtrl.loading}
        isRefreshing={dataCtrl.isRefreshing}
        downloadAllProgress={downloadCtrl.downloadAllProgress}
        searchQuery={dataCtrl.searchQuery}
        contributors={dataCtrl.contributors}
        contributorFilter={dataCtrl.contributorFilter}
        selectedContributor={derived.selectedContributor}
        contributorSections={derived.contributorSections}
        isContributorMenuOpen={viewport.isContributorMenuOpen}
        contributorDropdownRef={viewport.contributorDropdownRef}
        sortOrder={dataCtrl.sortOrder}
        statusFilter={dataCtrl.statusFilter}
        statusFilterOptions={derived.statusFilterOptions}
        selectedStatusOption={derived.selectedStatusOption}
        isStatusMenuOpen={viewport.isStatusMenuOpen}
        statusDropdownRef={viewport.statusDropdownRef}
        uniqueDatasets={derived.uniqueDatasets}
        datasetFilter={dataCtrl.datasetFilter}
        isDatasetMenuOpen={viewport.isDatasetMenuOpen}
        datasetDropdownRef={viewport.datasetDropdownRef}
        onSwitchViewScope={viewport.handleSwitchViewScope}
        onManualRefresh={dataCtrl.handleManualRefresh}
        onCancelDownloadAll={downloadCtrl.handleCancelDownloadAll}
        onDownloadAll={() => void downloadCtrl.handleDownloadAll()}
        onSearchChange={(next) => {
          dataCtrl.setSearchQuery(next);
          dataCtrl.setCurrentPage(0);
          clearSelectionForFilterChange();
        }}
        onToggleContributorMenu={() => {
          const willOpen = !viewport.isContributorMenuOpen;
          viewport.setIsContributorMenuOpen(willOpen);
          if (willOpen) void dataCtrl.refreshContributorsDirectory(false);
        }}
        onSelectContributor={(id) => {
          dataCtrl.setContributorFilter(id);
          dataCtrl.setCurrentPage(0);
          clearSelectionForFilterChange();
          viewport.setIsContributorMenuOpen(false);
        }}
        onToggleSortOrder={() => {
          dataCtrl.setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'));
          dataCtrl.setCurrentPage(0);
          dataCtrl.setMatchingSelectionHint(null);
        }}
        onToggleStatusMenu={() => viewport.setIsStatusMenuOpen((open) => !open)}
        onSelectStatusFilter={(val) => {
          dataCtrl.setStatusFilter(val);
          dataCtrl.setCurrentPage(0);
          clearSelectionForFilterChange();
          viewport.setIsStatusMenuOpen(false);
        }}
        onToggleDatasetMenu={() => viewport.setIsDatasetMenuOpen((open) => !open)}
        onSelectDatasetFilter={(ds) => {
          dataCtrl.setDatasetFilter(ds);
          dataCtrl.setCurrentPage(0);
          clearSelectionForFilterChange();
          viewport.setIsDatasetMenuOpen(false);
        }}
      />

      <UploadsOversightPanels
        isAdmin={isAdmin}
        canManageTraining={canManageTraining}
        effectiveViewScope={dataCtrl.effectiveViewScope}
        filteredTotal={derived.filteredTotal}
        uploadsLength={dataCtrl.uploads.length}
        selectedIds={dataCtrl.selectedIds}
        allMatchingSelected={viewport.allMatchingSelected}
        isSelectingAllMatching={dataCtrl.isSelectingAllMatching}
        matchingSelectionHint={dataCtrl.matchingSelectionHint}
        deleteProgress={bulkCtrl.deleteProgress}
        bulkActionMode={bulkCtrl.bulkActionMode}
        isCancellingDelete={bulkCtrl.isCancellingDelete}
        downloadAllProgress={downloadCtrl.downloadAllProgress}
        deleteSuccessMessage={dataCtrl.deleteSuccessMessage}
        errorMessage={dataCtrl.errorMessage}
        isRefreshing={dataCtrl.isRefreshing}
        bulkToolbarLabels={DEFAULT_BULK_TOOLBAR_LABELS}
        workbench={workbench}
        onToggleSelectAllVisible={() => void viewport.handleToggleSelectAllVisible()}
        onClearSelection={viewport.handleClearSelection}
        onBulkRestore={() => void bulkCtrl.runTrashOrRestoreIds(Array.from(dataCtrl.selectedIds), false)}
        onOpenPermanentDeleteModal={() => bulkCtrl.setPendingPermanentDeleteIds(Array.from(dataCtrl.selectedIds))}
        onBulkTrash={() => void bulkCtrl.runTrashOrRestoreIds(Array.from(dataCtrl.selectedIds), true)}
        onBulkTrainingStatus={(next) => void bulkCtrl.runTrainingStatusIds(Array.from(dataCtrl.selectedIds), next)}
        onBulkQualityStatus={(opts) => void bulkCtrl.runQualityStatusIds(Array.from(dataCtrl.selectedIds), opts)}
        onCancelBulkDelete={bulkCtrl.handleCancelBulkDelete}
        onDismissSuccess={() => dataCtrl.setDeleteSuccessMessage(null)}
        onManualRefresh={dataCtrl.handleManualRefresh}
        onDismissError={() => dataCtrl.setErrorMessage(null)}
      />

      <UploadsTableGrid
        tableContainerRef={viewport.tableContainerRef}
        selectAllCheckboxRef={viewport.selectAllCheckboxRef}
        measureRowRef={viewport.measureRowRef}
        isAdmin={isAdmin}
        adminFilterMineOnly={adminFilterMineOnly}
        canManageTraining={canManageTraining}
        currentUserId={currentUserId}
        effectiveViewScope={dataCtrl.effectiveViewScope}
        loading={dataCtrl.loading}
        uploadsLength={dataCtrl.uploads.length}
        filteredUploads={dataCtrl.uploads}
        renderedUploads={viewport.renderedUploads}
        hasSecondaryFilters={derived.hasSecondaryFilters}
        allVisibleSelected={viewport.allVisibleSelected}
        isDeleteDisabled={Boolean(bulkCtrl.deleteProgress)}
        selectedIds={dataCtrl.selectedIds}
        downloadingId={downloadCtrl.downloadingId}
        openRowStatusMenu={viewport.openRowStatusMenu}
        topSpacerHeight={viewport.topSpacerHeight}
        bottomSpacerHeight={viewport.bottomSpacerHeight}
        uploadDisplayById={derived.uploadDisplayById}
        serialById={derived.serialById}
        onTableScroll={viewport.handleTableScroll}
        onToggleSelectCurrentPage={viewport.handleToggleSelectCurrentPage}
        onResetFilters={() => {
          dataCtrl.setSearchQuery('');
          dataCtrl.setContributorFilter('all');
          dataCtrl.setStatusFilter('all');
          dataCtrl.setDatasetFilter('all');
          dataCtrl.setCurrentPage(0);
          clearSelectionForFilterChange();
        }}
        onToggleRowSelection={viewport.handleToggleRowSelection}
        onOpenRowStatusMenu={viewport.handleOpenRowStatusMenu}
        onDownloadRow={downloadCtrl.handleDownloadRow}
        onSendToQualityCheck={bulkCtrl.handleSendSingleToQualityCheck}
        onMarkQualityPassed={bulkCtrl.handleMarkSingleQualityPassed}
        onMoveQcToActive={bulkCtrl.handleMoveSingleQcToActive}
        onSendToTraining={bulkCtrl.handleSendSingleToTraining}
        onMarkCompleted={bulkCtrl.handleMarkSingleCompleted}
        onReturnToActive={bulkCtrl.handleReturnSingleToActive}
        onMoveToTrash={bulkCtrl.handleMoveSingleToTrash}
        onRestore={bulkCtrl.handleRestoreSingle}
        onDeleteForeverSingle={bulkCtrl.handleDeleteForeverSingle}
      />

      <UploadsTablePaginationFooter
        filteredTotal={derived.filteredTotal}
        currentPage={dataCtrl.currentPage}
        totalPages={derived.totalPages}
        isRefreshing={dataCtrl.isRefreshing}
        onGoToPage={(nextPage) => {
          dataCtrl.setCurrentPage(nextPage);
          if (viewport.tableContainerRef.current) viewport.tableContainerRef.current.scrollTop = 0;
          viewport.setScrollTop(0);
        }}
      />

      <RowStatusPopoverPortal
        canManageTraining={canManageTraining}
        menu={viewport.openRowStatusMenu}
        rowStatusOptions={ROW_STATUS_OPTIONS}
        renderStatusOptionIcon={renderStatusOptionIcon}
        onDismiss={() => viewport.setOpenRowStatusMenu(null)}
        onUpdateStatus={(targetId, nextVal) => void downloadCtrl.handleUpdateStatus(targetId, nextVal)}
      />

      {isAdmin && canManageTraining && workbench.showTrainingGuideModal && (
        <TrainingGuideModal
          agentKeys={workbench.agentKeys}
          selectedAgentKeyId={workbench.selectedAgentKeyId}
          selectedAgentKeyObj={workbench.selectedAgentKeyObj}
          generatingAgentKey={workbench.generatingAgentKey}
          copyingAgentKey={workbench.copyingAgentKey}
          copiedAgentTarget={workbench.copiedAgentTarget}
          trainingSnippets={workbench.trainingSnippets}
          onClose={() => workbench.setShowTrainingGuideModal(false)}
          onSelectAgentKey={workbench.setSelectedAgentKeyId}
          onCopyAgentKey={() => void workbench.handleCopyAgentKey()}
          onGenerateAgentKey={(label) => void workbench.handleGenerateAgentKeyForPanel(label)}
          onCopyTrainingSnippet={(target) => void workbench.handleCopyTrainingSnippet(target)}
        />
      )}

      {isAdmin && bulkCtrl.pendingPermanentDeleteIds && bulkCtrl.pendingPermanentDeleteIds.length > 0 && (
        <PermanentDeleteModal
          pendingPermanentDeleteIds={bulkCtrl.pendingPermanentDeleteIds}
          selectedContributorBreakdown={selectedContributorBreakdown}
          onCancel={() => bulkCtrl.setPendingPermanentDeleteIds(null)}
          onConfirm={() => void bulkCtrl.handleConfirmBulkDelete()}
        />
      )}
    </div>
  );
});
