import React from 'react';
import type { ChunkedDeleteProgress, UploadViewScope } from '../../../../lib/bulkDelete';
import type { QualityStatus, TrainingStatus } from '../../../../types/database';
import type { BulkActionMode, BulkActionToolbarLabels } from '../../uploadsBulk.types';
import type { useAuditWorkbenchController } from '../../useAuditWorkbenchController';
import { AuditWorkbenchPanel } from './AuditWorkbenchPanel';
import { UploadsBulkToolbar } from './UploadsBulkToolbar';
import {
  BulkProgressBanner,
  DownloadAllProgressBanner,
  StatusAlertBanners,
} from './UploadsBulkBannersAndModal';
import { UploadsTrainingQueueBanner } from './UploadsScopeTabs';

interface UploadsOversightPanelsProps {
  isAdmin: boolean;
  canManageTraining: boolean;
  effectiveViewScope: UploadViewScope;
  filteredTotal: number;
  uploadsLength: number;
  selectedIds: Set<string>;
  allMatchingSelected: boolean;
  isSelectingAllMatching: boolean;
  matchingSelectionHint: string | null;
  deleteProgress: ChunkedDeleteProgress | null;
  bulkActionMode: BulkActionMode;
  isCancellingDelete: boolean;
  downloadAllProgress: { done: number; total: number } | null;
  deleteSuccessMessage: string | null;
  errorMessage: string | null;
  isRefreshing: boolean;
  bulkToolbarLabels: BulkActionToolbarLabels;
  workbench: ReturnType<typeof useAuditWorkbenchController>;
  onToggleSelectAllVisible: () => void;
  onClearSelection: () => void;
  onBulkRestore: () => void;
  onOpenPermanentDeleteModal: () => void;
  onBulkTrash: () => void;
  onBulkTrainingStatus: (next: TrainingStatus) => void;
  onBulkQualityStatus: (opts: {
    inQualityQueue: boolean | null;
    qualityStatus: QualityStatus | null;
    action: 'send_to_quality_check' | 'mark_quality_passed' | 'move_to_active';
  }) => void;
  onCancelBulkDelete: () => void;
  onDismissSuccess: () => void;
  onManualRefresh: () => void;
  onDismissError: () => void;
}

/**
 * Audit workbench, training queue guide banner, bulk toolbar, and alert banners for UploadsTable.
 */
export const UploadsOversightPanels: React.FC<UploadsOversightPanelsProps> = ({
  isAdmin,
  canManageTraining,
  effectiveViewScope,
  filteredTotal,
  uploadsLength,
  selectedIds,
  allMatchingSelected,
  isSelectingAllMatching,
  matchingSelectionHint,
  deleteProgress,
  bulkActionMode,
  isCancellingDelete,
  downloadAllProgress,
  deleteSuccessMessage,
  errorMessage,
  isRefreshing,
  bulkToolbarLabels,
  workbench,
  onToggleSelectAllVisible,
  onClearSelection,
  onBulkRestore,
  onOpenPermanentDeleteModal,
  onBulkTrash,
  onBulkTrainingStatus,
  onBulkQualityStatus,
  onCancelBulkDelete,
  onDismissSuccess,
  onManualRefresh,
  onDismissError,
}) => (
  <>
    {downloadAllProgress && (
      <DownloadAllProgressBanner
        done={downloadAllProgress.done}
        total={downloadAllProgress.total}
      />
    )}

    {isAdmin && canManageTraining && effectiveViewScope === 'quality_check' && (
      <AuditWorkbenchPanel
        uploadReferenceZipLabel="Upload Reference ZIP"
        copyAgentPromptLabel="Copy Agent Prompt"
        auditReference={workbench.auditReference}
        loadingAuditRef={workbench.loadingAuditRef}
        uploadingAuditRef={workbench.uploadingAuditRef}
        deletingAuditRef={workbench.deletingAuditRef}
        agentKeys={workbench.agentKeys}
        selectedAgentKeyId={workbench.selectedAgentKeyId}
        selectedAgentKeyObj={workbench.selectedAgentKeyObj}
        generatingAgentKey={workbench.generatingAgentKey}
        copyingAgentKey={workbench.copyingAgentKey}
        copiedAgentTarget={workbench.copiedAgentTarget}
        showAgentPromptPreview={workbench.showAgentPromptPreview}
        previewAgentPromptText={workbench.previewAgentPromptText}
        auditRefInputRef={workbench.auditRefInputRef}
        onUploadReference={(e) => void workbench.handleUploadAuditReference(e)}
        onRemoveReference={() => void workbench.handleRemoveAuditReference()}
        onSelectAgentKey={workbench.setSelectedAgentKeyId}
        onCopyAgentKey={() => void workbench.handleCopyAgentKey()}
        onGenerateAgentKey={(label) => void workbench.handleGenerateAgentKeyForPanel(label)}
        onTogglePromptPreview={workbench.toggleAgentPromptPreview}
        onCopyAgentPrompt={() => void workbench.handleCopyAgentPrompt()}
      />
    )}

    {isAdmin && canManageTraining && effectiveViewScope === 'training' && (
      <UploadsTrainingQueueBanner onOpenGuide={() => workbench.setShowTrainingGuideModal(true)} />
    )}

    {isAdmin && (uploadsLength > 0 || selectedIds.size > 0) && (
      <UploadsBulkToolbar
        labels={bulkToolbarLabels}
        filteredTotal={filteredTotal}
        selectedCount={selectedIds.size}
        allMatchingSelected={allMatchingSelected}
        isSelectingAllMatching={isSelectingAllMatching}
        matchingSelectionHint={matchingSelectionHint}
        deleteProgress={deleteProgress}
        effectiveViewScope={effectiveViewScope}
        canManageTraining={canManageTraining}
        onToggleSelectAllVisible={onToggleSelectAllVisible}
        onClearSelection={onClearSelection}
        onBulkRestore={onBulkRestore}
        onOpenPermanentDeleteModal={onOpenPermanentDeleteModal}
        onBulkTrash={onBulkTrash}
        onBulkTrainingStatus={onBulkTrainingStatus}
        onBulkQualityStatus={onBulkQualityStatus}
      />
    )}

    {deleteProgress && (
      <BulkProgressBanner
        deleteProgress={deleteProgress}
        bulkActionMode={bulkActionMode}
        isCancellingDelete={isCancellingDelete}
        onCancelBulkDelete={onCancelBulkDelete}
      />
    )}

    <StatusAlertBanners
      deleteSuccessMessage={deleteSuccessMessage}
      errorMessage={errorMessage}
      isRefreshing={isRefreshing}
      onDismissSuccess={onDismissSuccess}
      onManualRefresh={onManualRefresh}
      onDismissError={onDismissError}
    />
  </>
);
