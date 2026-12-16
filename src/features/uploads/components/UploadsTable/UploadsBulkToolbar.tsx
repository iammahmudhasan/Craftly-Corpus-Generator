import React from 'react';
import { CheckCircle2, Layers, Loader2, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import type { ChunkedDeleteProgress, UploadViewScope } from '../../../../lib/bulkDelete';
import type { QualityStatus, TrainingStatus } from '../../../../types/database';
import type { BulkActionToolbarLabels } from '../../uploadsBulk.types';

export interface UploadsBulkToolbarProps {
  labels: BulkActionToolbarLabels;
  filteredTotal: number;
  selectedCount: number;
  allMatchingSelected: boolean;
  isSelectingAllMatching: boolean;
  matchingSelectionHint: string | null;
  deleteProgress: ChunkedDeleteProgress | null;
  effectiveViewScope: UploadViewScope;
  canManageTraining: boolean;
  onToggleSelectAllVisible: () => void;
  onClearSelection: () => void;
  onBulkRestore: () => void;
  onOpenPermanentDeleteModal: () => void;
  onBulkTrash: () => void;
  onBulkTrainingStatus: (status: TrainingStatus) => void;
  onBulkQualityStatus: (options: {
    inQualityQueue: boolean | null;
    qualityStatus: QualityStatus | null;
    action: 'send_to_quality_check' | 'mark_quality_passed' | 'move_to_active';
  }) => void;
}

export const UploadsBulkToolbar: React.FC<UploadsBulkToolbarProps> = ({
  labels,
  filteredTotal,
  selectedCount,
  allMatchingSelected,
  isSelectingAllMatching,
  matchingSelectionHint,
  deleteProgress,
  effectiveViewScope,
  canManageTraining,
  onToggleSelectAllVisible,
  onClearSelection,
  onBulkRestore,
  onOpenPermanentDeleteModal,
  onBulkTrash,
  onBulkTrainingStatus,
  onBulkQualityStatus,
}) => (
  <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#FAFAFA] border border-zinc-200/90 flex flex-wrap items-center justify-between gap-2.5">
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <button
        type="button"
        onClick={onToggleSelectAllVisible}
        disabled={filteredTotal === 0 || Boolean(deleteProgress) || isSelectingAllMatching}
        className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-md border border-zinc-300 hover:border-black bg-white text-zinc-800 hover:text-black font-medium transition-colors disabled:opacity-50"
      >
        {isSelectingAllMatching ? (
          <>
            <Loader2 className="w-3 h-3 animate-spin text-black" />
            <span>Selecting...</span>
          </>
        ) : (
          <>
            <span>{allMatchingSelected ? 'Deselect All' : 'Select All'}</span>
            <span className="font-mono text-[11px] text-zinc-500">
              ({filteredTotal.toLocaleString()})
            </span>
          </>
        )}
      </button>

      {matchingSelectionHint && (
        <span className="text-[11px] font-mono text-zinc-600">{matchingSelectionHint}</span>
      )}

      {selectedCount > 0 ? (
        <>
          <span className="px-2.5 py-1 rounded-md bg-black text-white font-mono text-[11px] font-semibold">
            {selectedCount} selected
          </span>
          <button
            type="button"
            onClick={onClearSelection}
            disabled={Boolean(deleteProgress)}
            className="px-2 py-1 rounded-md text-xs text-zinc-600 hover:text-black hover:bg-zinc-200/60 transition-colors disabled:opacity-50"
          >
            Clear Selection
          </button>
        </>
      ) : (
        <span className="hidden sm:inline text-[11px] text-zinc-500">
          {effectiveViewScope === 'trash'
            ? 'Select archives to Restore back to active corpus or Delete Permanently.'
            : canManageTraining && effectiveViewScope === 'quality_check'
              ? 'Select Quality Check archives to Send directly to Training, Mark Quality Passed, or optionally Move to Active.'
              : canManageTraining && effectiveViewScope === 'training'
                ? 'Select archives in Training to Mark Completed or Return to Active.'
                : canManageTraining
                  ? 'Select individual archives or click Select All to send to Quality Check, send to Training, or move to Trash.'
                  : 'Select individual archives or click Select All to move archives to Trash.'}
        </span>
      )}
    </div>

    {selectedCount > 0 &&
      (effectiveViewScope === 'trash' ? (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onBulkRestore}
            disabled={Boolean(deleteProgress)}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-black text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5 text-black shrink-0" />
            <span>{labels.formatRestoreLabel(selectedCount)}</span>
          </button>
          <button
            type="button"
            onClick={onOpenPermanentDeleteModal}
            disabled={Boolean(deleteProgress)}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5 text-white shrink-0" />
            <span>
              {labels.deletePermanentlyLabel} ({selectedCount})
            </span>
          </button>
        </div>
      ) : canManageTraining && effectiveViewScope === 'quality_check' ? (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onBulkTrainingStatus('in_training')}
            disabled={Boolean(deleteProgress)}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-black hover:bg-zinc-800 text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Layers className="w-3.5 h-3.5 text-white shrink-0" />
            <span>
              {labels.sendToTrainingLabel} ({selectedCount})
            </span>
          </button>
          <button
            type="button"
            onClick={() =>
              onBulkQualityStatus({
                inQualityQueue: null,
                qualityStatus: 'quality_passed',
                action: 'mark_quality_passed',
              })
            }
            disabled={Boolean(deleteProgress)}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-black text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-black shrink-0" />
            <span>
              {labels.markQualityPassedLabel} ({selectedCount})
            </span>
          </button>
          <button
            type="button"
            onClick={() =>
              onBulkQualityStatus({
                inQualityQueue: false,
                qualityStatus: null,
                action: 'move_to_active',
              })
            }
            disabled={Boolean(deleteProgress)}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-zinc-700 hover:text-black text-xs font-medium shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
            <span>
              {labels.moveToActiveLabel} ({selectedCount})
            </span>
          </button>
          <button
            type="button"
            onClick={onBulkTrash}
            disabled={Boolean(deleteProgress)}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-black text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5 text-white shrink-0" />
            <span>
              {labels.moveToTrashLabel} ({selectedCount})
            </span>
          </button>
        </div>
      ) : canManageTraining && effectiveViewScope === 'training' ? (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onBulkTrainingStatus('completed')}
            disabled={Boolean(deleteProgress)}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-black hover:bg-zinc-800 text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-white shrink-0" />
            <span>
              {labels.markCompletedLabel} ({selectedCount})
            </span>
          </button>
          <button
            type="button"
            onClick={() => onBulkTrainingStatus('none')}
            disabled={Boolean(deleteProgress)}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-black text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5 text-black shrink-0" />
            <span>
              {labels.returnToActiveLabel} ({selectedCount})
            </span>
          </button>
          <button
            type="button"
            onClick={onBulkTrash}
            disabled={Boolean(deleteProgress)}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-black text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5 text-white shrink-0" />
            <span>
              {labels.moveToTrashLabel} ({selectedCount})
            </span>
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canManageTraining && (
            <>
              <button
                type="button"
                onClick={() =>
                  onBulkQualityStatus({
                    inQualityQueue: true,
                    qualityStatus: 'in_quality_check',
                    action: 'send_to_quality_check',
                  })
                }
                disabled={Boolean(deleteProgress)}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-black text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-black shrink-0" />
                <span>
                  {labels.sendToQualityCheckLabel} ({selectedCount})
                </span>
              </button>
              <button
                type="button"
                onClick={() => onBulkTrainingStatus('in_training')}
                disabled={Boolean(deleteProgress)}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-black hover:bg-zinc-800 text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Layers className="w-3.5 h-3.5 text-white shrink-0" />
                <span>
                  {labels.sendToTrainingLabel} ({selectedCount})
                </span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onBulkTrash}
            disabled={Boolean(deleteProgress)}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-black text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5 text-white shrink-0" />
            <span>
              {labels.moveToTrashLabel} ({selectedCount})
            </span>
          </button>
        </div>
      ))}
  </div>
);
