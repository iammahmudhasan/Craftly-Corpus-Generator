import React from 'react';
import type { UploadViewScope } from '../../../../lib/bulkDelete';
import { formatBytes } from '../../../../lib/supabase';
import type { CorpusUpload } from '../../../../types/database';
import type { RowStatusChoice } from '../../uploadRow.model';
import type { UploadDisplayEntry } from '../../uploadsDisplay.model';
import { UploadTableRow } from './UploadTableRow';
import { UploadsTableEmptyOrLoadingRow } from './UploadsTableExtras';

interface UploadsTableGridProps {
  tableContainerRef: React.RefObject<HTMLDivElement | null>;
  selectAllCheckboxRef: React.RefObject<HTMLInputElement | null>;
  measureRowRef: React.RefObject<HTMLTableRowElement | null>;
  isAdmin: boolean;
  adminFilterMineOnly: boolean;
  canManageTraining: boolean;
  currentUserId: string | null;
  effectiveViewScope: UploadViewScope;
  loading: boolean;
  uploadsLength: number;
  filteredUploads: CorpusUpload[];
  renderedUploads: CorpusUpload[];
  hasSecondaryFilters: boolean;
  allVisibleSelected: boolean;
  isDeleteDisabled: boolean;
  selectedIds: Set<string>;
  downloadingId: string | null;
  openRowStatusMenu: { uploadId: string; currentValue: RowStatusChoice } | null;
  topSpacerHeight: number;
  bottomSpacerHeight: number;
  uploadDisplayById: Map<string, UploadDisplayEntry>;
  serialById: Map<string, number>;
  onTableScroll: (e: React.UIEvent<HTMLDivElement>) => void;
  onToggleSelectCurrentPage: () => void;
  onResetFilters: () => void;
  onToggleRowSelection: (id: string) => void;
  onOpenRowStatusMenu: (
    id: string,
    currentValue: RowStatusChoice,
    anchorEl: HTMLButtonElement
  ) => void;
  onDownloadRow: (
    uploadId: string,
    storagePath: string,
    originalFilename: string,
    corpusSeq?: number | null
  ) => void;
  onSendToQualityCheck: (id: string) => void;
  onMarkQualityPassed: (id: string) => void;
  onMoveQcToActive: (id: string) => void;
  onSendToTraining: (id: string) => void;
  onMarkCompleted: (id: string) => void;
  onReturnToActive: (id: string) => void;
  onMoveToTrash: (id: string) => void;
  onRestore: (id: string) => void;
  onDeleteForeverSingle: (id: string) => void;
}

/**
 * Scrollable virtualized corpus uploads table grid.
 */
export const UploadsTableGrid: React.FC<UploadsTableGridProps> = ({
  tableContainerRef,
  selectAllCheckboxRef,
  measureRowRef,
  isAdmin,
  adminFilterMineOnly,
  canManageTraining,
  currentUserId,
  effectiveViewScope,
  loading,
  uploadsLength,
  filteredUploads,
  renderedUploads,
  hasSecondaryFilters,
  allVisibleSelected,
  isDeleteDisabled,
  selectedIds,
  downloadingId,
  openRowStatusMenu,
  topSpacerHeight,
  bottomSpacerHeight,
  uploadDisplayById,
  serialById,
  onTableScroll,
  onToggleSelectCurrentPage,
  onResetFilters,
  onToggleRowSelection,
  onOpenRowStatusMenu,
  onDownloadRow,
  onSendToQualityCheck,
  onMarkQualityPassed,
  onMoveQcToActive,
  onSendToTraining,
  onMarkCompleted,
  onReturnToActive,
  onMoveToTrash,
  onRestore,
  onDeleteForeverSingle,
}) => {
  const colSpan = isAdmin && !adminFilterMineOnly ? 8 : isAdmin ? 7 : 6;
  const showContributorColumn = Boolean(isAdmin && !adminFilterMineOnly);

  return (
    <div
      ref={tableContainerRef}
      onScroll={onTableScroll}
      className={`${
        isAdmin ? 'h-[460px]' : 'max-h-[500px]'
      } overflow-y-auto overflow-x-auto max-md:overflow-x-hidden lg:overflow-x-visible rounded-xl border border-zinc-200/90 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.02)]`}
    >
      <table className="w-full text-left border-collapse max-md:block">
        <thead className="sticky top-0 z-20 bg-[#FAFAFA] shadow-[0_1px_0_0_#e4e4e7] max-md:hidden">
          <tr className="bg-[#FAFAFA] text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
            {isAdmin && (
              <th className="py-3 pl-3 pr-1.5 w-8">
                <input
                  ref={selectAllCheckboxRef}
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={onToggleSelectCurrentPage}
                  disabled={filteredUploads.length === 0 || isDeleteDisabled}
                  aria-label="Select all visible archives on this page"
                  className="h-3.5 w-3.5 rounded border-zinc-300 text-black focus:ring-black cursor-pointer accent-black"
                />
              </th>
            )}
            <th className="py-3 px-2.5 whitespace-nowrap">Archive / Filename</th>
            {showContributorColumn && <th className="py-3 px-2.5 whitespace-nowrap">Contributor</th>}
            <th className="hidden 2xl:table-cell py-3 px-2.5 whitespace-nowrap">Dataset / Model</th>
            <th className="hidden xl:table-cell py-3 px-2.5 whitespace-nowrap">Size</th>
            <th className="py-3 px-2.5 whitespace-nowrap">Status</th>
            <th className="hidden md:table-cell py-3 px-2.5 whitespace-nowrap">Timestamp</th>
            <th className="py-3 pl-2 pr-3 text-right whitespace-nowrap w-[1%]">Action</th>
          </tr>
        </thead>
        <tbody className="relative z-0 text-xs max-md:block">
          {(loading && uploadsLength === 0) || filteredUploads.length === 0 ? (
            <UploadsTableEmptyOrLoadingRow
              loading={loading && uploadsLength === 0}
              colSpan={colSpan}
              isAdmin={isAdmin}
              hasSecondaryFilters={hasSecondaryFilters}
              effectiveViewScope={effectiveViewScope}
              canManageTraining={canManageTraining}
              onResetFilters={onResetFilters}
            />
          ) : (
            <>
              {topSpacerHeight > 0 && (
                <tr aria-hidden="true" className="max-md:block" style={{ height: `${topSpacerHeight}px` }}>
                  <td colSpan={colSpan} className="p-0 border-0" />
                </tr>
              )}
              {renderedUploads.map((upload, idx) => {
                const display = uploadDisplayById.get(upload.id);
                return (
                  <UploadTableRow
                    key={upload.id}
                    id={upload.id}
                    serialNumber={display?.displaySerial ?? serialById.get(upload.id) ?? 1}
                    corpusSeq={upload.corpus_seq ?? null}
                    primaryFilename={display?.primaryFilename ?? upload.original_filename}
                    originalFilename={upload.original_filename}
                    storagePath={upload.storage_path}
                    uploaderName={display?.uploaderName || `User ${upload.uploaded_by.slice(0, 8)}`}
                    uploaderEmail={upload.uploader_profile?.email ?? null}
                    uploaderAvatarUrl={display?.uploaderAvatarUrl ?? null}
                    isMine={upload.uploaded_by === currentUserId}
                    showContributorColumn={showContributorColumn}
                    datasetName={upload.dataset_name}
                    modelVersion={upload.model_version ?? null}
                    formattedSize={display?.formattedSize || formatBytes(upload.file_size_bytes)}
                    status={upload.status}
                    trainingStatus={upload.training_status ?? 'none'}
                    inQualityQueue={Boolean(upload.in_quality_queue)}
                    qualityStatus={upload.quality_status ?? 'unchecked'}
                    qualityNotes={upload.quality_notes ?? null}
                    isAdmin={isAdmin}
                    canManageTraining={canManageTraining}
                    viewScope={effectiveViewScope}
                    dateLabel={display?.dateLabel || ''}
                    timeLabel={display?.timeLabel || ''}
                    trashedDateLabel={display?.trashedDateLabel ?? null}
                    trashedTimeLabel={display?.trashedTimeLabel ?? null}
                    queuedDateLabel={display?.queuedDateLabel ?? null}
                    queuedTimeLabel={display?.queuedTimeLabel ?? null}
                    qualityQueuedDateLabel={display?.qualityQueuedDateLabel ?? null}
                    qualityQueuedTimeLabel={display?.qualityQueuedTimeLabel ?? null}
                    isSelected={selectedIds.has(upload.id)}
                    isDownloading={downloadingId === upload.id}
                    isDeleteDisabled={isDeleteDisabled}
                    isStatusMenuOpen={openRowStatusMenu?.uploadId === upload.id}
                    measureRowRef={idx === 0 ? measureRowRef : undefined}
                    onToggleSelect={onToggleRowSelection}
                    onOpenStatusMenu={onOpenRowStatusMenu}
                    onDownload={onDownloadRow}
                    onSendToQualityCheck={onSendToQualityCheck}
                    onMarkQualityPassed={onMarkQualityPassed}
                    onMoveQcToActive={onMoveQcToActive}
                    onSendToTraining={onSendToTraining}
                    onMarkCompleted={onMarkCompleted}
                    onReturnToActive={onReturnToActive}
                    onMoveToTrash={onMoveToTrash}
                    onRestore={onRestore}
                    onDeleteForeverSingle={onDeleteForeverSingle}
                  />
                );
              })}
              {bottomSpacerHeight > 0 && (
                <tr aria-hidden="true" className="max-md:block" style={{ height: `${bottomSpacerHeight}px` }}>
                  <td colSpan={colSpan} className="p-0 border-0" />
                </tr>
              )}
            </>
          )}
        </tbody>
      </table>
    </div>
  );
};
