import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileArchive,
  Loader2,
} from 'lucide-react';
import { UserAvatar } from '../../../../components/UserAvatar';
import type { UploadViewScope } from '../../../../lib/bulkDelete';
import type { QualityStatus, TrainingStatus, UploadStatus } from '../../../../types/database';
import {
  phoneCardLayout,
  resolveRowStatusChoice,
  ROW_STATUS_OPTIONS,
  type RowStatusChoice,
} from '../../uploadRow.model';
import { UploadRowActions } from './UploadRowActions';
import { renderStatusBadge } from './UploadStatusBadges';

export interface UploadTableRowProps {
  id: string;
  serialNumber: number;
  corpusSeq: number | null;
  primaryFilename: string;
  originalFilename: string;
  storagePath: string;
  uploaderName: string;
  uploaderEmail: string | null;
  uploaderAvatarUrl?: string | null;
  isMine: boolean;
  showContributorColumn: boolean;
  datasetName: string;
  modelVersion: string | null;
  formattedSize: string;
  status: UploadStatus;
  trainingStatus: TrainingStatus;
  inQualityQueue: boolean;
  qualityStatus: QualityStatus;
  qualityNotes: string | null;
  isAdmin: boolean;
  canManageTraining: boolean;
  viewScope: UploadViewScope;
  dateLabel: string;
  timeLabel: string;
  trashedDateLabel: string | null;
  trashedTimeLabel: string | null;
  queuedDateLabel: string | null;
  queuedTimeLabel: string | null;
  qualityQueuedDateLabel: string | null;
  qualityQueuedTimeLabel: string | null;
  isSelected: boolean;
  isDownloading: boolean;
  isDeleteDisabled: boolean;
  isStatusMenuOpen: boolean;
  measureRowRef?: React.Ref<HTMLTableRowElement>;
  onToggleSelect: (id: string) => void;
  onOpenStatusMenu: (
    id: string,
    currentValue: RowStatusChoice,
    anchorEl: HTMLButtonElement
  ) => void;
  onDownload: (
    id: string,
    storagePath: string,
    originalFilename: string,
    corpusSeq: number | null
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

export const UploadTableRow = React.memo<UploadTableRowProps>(function UploadTableRow({
  id,
  serialNumber,
  corpusSeq,
  primaryFilename,
  originalFilename,
  storagePath,
  uploaderName,
  uploaderEmail,
  uploaderAvatarUrl,
  isMine,
  showContributorColumn,
  datasetName,
  modelVersion,
  formattedSize,
  status,
  trainingStatus,
  inQualityQueue,
  qualityStatus,
  qualityNotes,
  isAdmin,
  canManageTraining,
  viewScope,
  dateLabel,
  timeLabel,
  trashedDateLabel,
  trashedTimeLabel,
  queuedDateLabel,
  queuedTimeLabel,
  qualityQueuedDateLabel,
  qualityQueuedTimeLabel,
  isSelected,
  isDownloading,
  isDeleteDisabled,
  isStatusMenuOpen,
  measureRowRef,
  onToggleSelect,
  onOpenStatusMenu,
  onDownload,
  onSendToQualityCheck,
  onMarkQualityPassed,
  onMoveQcToActive,
  onSendToTraining,
  onMarkCompleted,
  onReturnToActive,
  onMoveToTrash,
  onRestore,
  onDeleteForeverSingle,
}) {
  const isTrashView = viewScope === 'trash';
  const isQualityView = viewScope === 'quality_check';
  const isTrainingView = viewScope === 'training';
  const rowSelectValue = resolveRowStatusChoice(status, trainingStatus);

  return (
    <tr
      ref={measureRowRef}
      style={phoneCardLayout(isAdmin, showContributorColumn)}
      className={`border-b border-zinc-100 last:border-b-0 transition-colors max-md:grid max-md:gap-x-3 max-md:gap-y-2.5 max-md:px-3.5 max-md:py-3.5 ${
        isAdmin && isSelected ? 'bg-zinc-100/80 hover:bg-zinc-100' : 'hover:bg-[#FAFAFA]'
      }`}
    >
      {isAdmin && (
        <td className="py-3 pl-3 pr-1.5 align-middle w-8 max-md:p-0 max-md:pt-0.5" style={{ gridArea: 'check' }}>
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => onToggleSelect(id)}
            disabled={isDeleteDisabled}
            aria-label={`Select ${originalFilename}`}
            className="h-3.5 w-3.5 rounded border-zinc-300 text-black focus:ring-black cursor-pointer accent-black"
          />
        </td>
      )}

      <td className="py-3 px-2.5 min-w-0 max-md:p-0" style={{ gridArea: 'file' }}>
        <div className="flex items-center gap-2 min-w-0">
          <div className="hidden 2xl:flex p-1.5 rounded-lg bg-[#FAFAFA] text-black shrink-0 border border-zinc-200">
            <FileArchive className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              {!canManageTraining && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-zinc-100 text-black border border-zinc-300 shrink-0 whitespace-nowrap">
                  #{serialNumber}
                </span>
              )}
              <span
                className="font-semibold text-black font-mono truncate max-w-[144px] max-md:max-w-none xl:max-w-[176px]"
                title={primaryFilename}
              >
                {primaryFilename}
              </span>
            </div>
            <div className="2xl:hidden text-[10px] font-mono text-zinc-400 truncate max-w-[155px] max-md:max-w-none mt-0.5">
              <span className="xl:hidden">{formattedSize}</span>
              <span className={!datasetName || datasetName === 'default-corpus' ? 'max-md:hidden' : ''}>
                <span className="xl:hidden"> · </span>
                {datasetName || 'default-corpus'}
              </span>
              {dateLabel && <span className="md:hidden"> · {dateLabel}</span>}
            </div>
          </div>
        </div>
      </td>

      {showContributorColumn && (
        <td className="py-3 px-2.5 min-w-0 max-md:p-0" style={{ gridArea: 'who' }}>
          <div className="flex items-center gap-2 min-w-0">
            <UserAvatar
              name={uploaderName}
              avatarUrl={uploaderAvatarUrl}
              size="xs"
              className="hidden sm:flex ring-1 ring-black/5 shrink-0"
            />
            <div className="min-w-0">
              <div
                className="font-semibold text-zinc-900 truncate max-w-[104px] max-md:max-w-none xl:max-w-[128px]"
                title={uploaderName}
              >
                {uploaderName}
                {isMine && <span className="ml-1 text-[10px] text-zinc-500 font-mono">(You)</span>}
              </div>
              {uploaderEmail && uploaderEmail !== uploaderName && (
                <div
                  className="text-[10px] text-zinc-400 font-mono truncate max-w-[104px] max-md:max-w-none xl:max-w-[128px]"
                  title={uploaderEmail}
                >
                  {uploaderEmail}
                </div>
              )}
            </div>
          </div>
        </td>
      )}

      <td className="hidden 2xl:table-cell py-3 px-2.5 whitespace-nowrap">
        <div className="space-y-0.5 font-mono">
          <span
            className="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#FAFAFA] text-zinc-900 border border-zinc-200 whitespace-nowrap truncate max-w-[104px]"
            title={datasetName || '—'}
          >
            {datasetName || '—'}
          </span>
          <div className="text-[10px] text-zinc-500">
            {modelVersion ? `model: ${modelVersion}` : '—'}
          </div>
        </div>
      </td>

      <td className="hidden xl:table-cell py-3 px-2.5 font-mono text-zinc-700 whitespace-nowrap text-[11px]">
        {formattedSize}
      </td>

      <td className="py-3 px-2.5 whitespace-nowrap max-md:p-0" style={{ gridArea: 'status' }}>
        {canManageTraining && !isTrashView && !isQualityView ? (
          <div className="inline-flex flex-col items-start gap-1">
            <button
              type="button"
              data-row-status-trigger="true"
              aria-haspopup="menu"
              aria-expanded={isStatusMenuOpen}
              disabled={isDeleteDisabled}
              onClick={(e) => onOpenStatusMenu(id, rowSelectValue, e.currentTarget)}
              title="Click to change archive status"
              className={`min-w-[108px] h-7 px-2.5 rounded-lg border inline-flex items-center justify-between gap-1.5 text-[11px] font-mono transition-colors focus:outline-none cursor-pointer disabled:opacity-45 ${
                rowSelectValue === 'completed'
                  ? 'bg-[#09090B] border-black text-white font-semibold'
                  : rowSelectValue === 'in_training'
                    ? 'bg-zinc-100 border-zinc-300 text-black font-medium'
                    : isStatusMenuOpen
                      ? 'border-black bg-zinc-100 text-black font-medium'
                      : 'border-zinc-200 bg-[#FAFAFA] text-zinc-800 hover:border-zinc-400 hover:text-black font-medium'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                {rowSelectValue === 'completed' ? (
                  <CheckCircle2 className="w-3 h-3 text-white shrink-0" />
                ) : rowSelectValue === 'in_training' ? (
                  <Loader2 className="w-3 h-3 text-black animate-spin shrink-0" />
                ) : rowSelectValue === 'failed' ? (
                  <AlertCircle className="w-3 h-3 text-black shrink-0" />
                ) : (
                  <Clock className="w-3 h-3 text-zinc-500 shrink-0" />
                )}
                <span>
                  {ROW_STATUS_OPTIONS.find((opt) => opt.value === rowSelectValue)?.label ?? 'Queued'}
                </span>
              </span>
              <ChevronDown
                className={`w-3 h-3 shrink-0 transition-transform ${
                  rowSelectValue === 'completed'
                    ? 'text-zinc-300'
                    : isStatusMenuOpen
                      ? 'rotate-180 text-black'
                      : 'text-zinc-400'
                }`}
              />
            </button>

            {qualityNotes && qualityStatus === 'needs_fix' && (
              <div
                className="text-[10px] font-mono text-zinc-500 truncate max-w-[116px] px-0.5"
                title={qualityNotes}
              >
                {qualityNotes}
              </div>
            )}
          </div>
        ) : (
          <div className="inline-flex flex-col items-stretch gap-1">
            {renderStatusBadge(status, trainingStatus, qualityStatus, inQualityQueue, true)}

            {qualityNotes && (isQualityView || qualityStatus === 'needs_fix') && (
              <div
                className="text-[10px] font-mono text-zinc-500 truncate max-w-[116px] px-0.5"
                title={qualityNotes}
              >
                {qualityNotes}
              </div>
            )}
          </div>
        )}
      </td>

      <td className="hidden md:table-cell py-3 px-2.5 font-mono text-zinc-700 text-[11px] whitespace-nowrap leading-tight">
        {isTrashView && trashedDateLabel ? (
          <div>
            <div>
              Trashed {trashedDateLabel}{' '}
              <span className="text-zinc-500">{trashedTimeLabel}</span>
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5">
              Uploaded {dateLabel} {timeLabel}
            </div>
          </div>
        ) : isQualityView && qualityQueuedDateLabel ? (
          <div>
            <div>
              In QC {qualityQueuedDateLabel}{' '}
              <span className="text-zinc-500">{qualityQueuedTimeLabel}</span>
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5">
              Uploaded {dateLabel} {timeLabel}
            </div>
          </div>
        ) : isTrainingView && queuedDateLabel ? (
          <div>
            <div>
              Queued {queuedDateLabel} <span className="text-zinc-500">{queuedTimeLabel}</span>
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5">
              Uploaded {dateLabel} {timeLabel}
            </div>
          </div>
        ) : (
          <div>
            <div className="text-zinc-800 font-medium">{dateLabel}</div>
            <div className="text-[10px] text-zinc-500 mt-0.5">{timeLabel}</div>
          </div>
        )}
      </td>

      <td className="py-3 pl-2 pr-3 text-right whitespace-nowrap shrink-0 max-md:p-0 max-md:text-left max-md:whitespace-normal" style={{ gridArea: 'act' }}>
        <UploadRowActions
          id={id}
          corpusSeq={corpusSeq}
          originalFilename={originalFilename}
          storagePath={storagePath}
          status={status}
          qualityStatus={qualityStatus}
          isAdmin={isAdmin}
          canManageTraining={canManageTraining}
          isQualityView={isQualityView}
          isTrainingView={isTrainingView}
          isTrashView={isTrashView}
          isDownloading={isDownloading}
          isDeleteDisabled={isDeleteDisabled}
          onDownload={onDownload}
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
      </td>
    </tr>
  );
});
