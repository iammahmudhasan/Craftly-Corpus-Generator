import React, { useEffect, useState, useCallback, useRef, useMemo, useDeferredValue } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import { supabase, supabaseUrl, BUCKET_NAME, formatBytes } from '../lib/supabase';
import { buildStoreZipBlob, type ZipBundleEntry } from '../lib/zipBundle';
import {
  clearSelection,
  computePaginatedSerialMap,
  computeSequentialSerialMap,
  DELETE_BATCH_SIZE,
  EMPTY_OVERSIGHT_SUMMARY,
  getVisibleSelectionStats,
  groupContributorsByRole,
  isAdminContributor,
  MAX_BULK_SELECT_MATCHING,
  MAX_DOWNLOAD_ALL_ARCHIVES,
  resolveArchiveDisplayInfo,
  runChunkedDelete,
  runChunkedQualityAction,
  runChunkedTrainingAction,
  runChunkedTrashAction,
  SERVER_PAGE_SIZE,
  sortUploadsForDisplay,
  toggleSelectAllVisible,
  toggleSingleSelection,
  type ChunkedDeleteProgress,
  type ContributorSummary,
  type DeleteBatchApiResponse,
  type OversightSummary,
  type QualityStatusBatchApiResponse,
  type TrainingStatusBatchApiResponse,
  type TrashBatchApiResponse,
  type UploadSortOrder,
  type UploadViewScope,
} from '../lib/bulkDelete';
import {
  buildProfileMapFromContributors,
  readUploadsSnapshot,
  writeUploadsSnapshot,
  type UploadsCacheScope,
} from '../lib/uploadsCache';
import { buildAuditAgentPrompt, buildTrainingGuideSnippets } from '../lib/agentGuides';
import { emitContributorsLeaderboardSync } from '../lib/workspaceLeaderboard';
import { warmAvatarCacheList } from '../lib/avatarCache';
import {
  fetchWithNetworkRetry,
  formatNetworkAwareError,
  runQueryWithRetry,
} from '../lib/networkRetry';
import { UserAvatar } from './UserAvatar';
import type {
  AuditReferenceArchive,
  CliApiKey,
  CorpusUpload,
  QualityStatus,
  TrainingStatus,
  UploadStatus,
  UserProfile,
} from '../types/database';
import { 
  Download, 
  Search, 
  RefreshCw, 
  Clock, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  FileArchive, 
  Copy, 
  Check,
  ArrowUpDown,
  X,
  Trash2,
  RotateCcw,
  Users,
  ChevronDown,
  ShieldCheck,
  Layers,
  Upload,
  Key,
  BookOpen,
  Terminal
} from 'lucide-react';

const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
});
const TIME_FORMATTER = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
});
const VIRTUALIZE_THRESHOLD = 60;
const ROW_OVERSCAN = 8;

function formatUploadTimestamp(iso: string): { dateLabel: string; timeLabel: string } {
  const d = new Date(iso);
  return {
    dateLabel: DATE_FORMATTER.format(d),
    timeLabel: TIME_FORMATTER.format(d),
  };
}

type RowStatusChoice = 'queued' | 'in_training' | 'completed' | 'failed';

const ROW_STATUS_OPTIONS: {
  value: RowStatusChoice;
  label: string;
  hint: string;
}[] = [
  { value: 'queued', label: 'Queued', hint: 'Active intake queue' },
  { value: 'in_training', label: 'In Training', hint: 'Staged for training' },
  { value: 'completed', label: 'Completed', hint: 'Training finished' },
  { value: 'failed', label: 'Failed', hint: 'Excluded & failed' },
];

function renderStatusOptionIcon(value: string) {
  switch (value) {
    case 'queued':
      return <Clock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />;
    case 'in_quality_check':
      return <ShieldCheck className="w-3.5 h-3.5 text-zinc-700 shrink-0" />;
    case 'needs_fix':
      return <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />;
    case 'quality_passed':
      return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />;
    case 'in_training':
      return <Loader2 className="w-3.5 h-3.5 text-black shrink-0" />;
    case 'completed':
      return <CheckCircle2 className="w-3.5 h-3.5 text-black shrink-0" />;
    case 'failed':
      return <AlertCircle className="w-3.5 h-3.5 text-zinc-400 shrink-0" />;
    default:
      return <Layers className="w-3.5 h-3.5 text-zinc-500 shrink-0" />;
  }
}

// Strict Monochrome Light-Mode Status Badges (module-level so rows never recreate it)
function renderStatusBadge(
  status: UploadStatus,
  trainingStatus?: TrainingStatus,
  qualityStatus?: QualityStatus,
  inQualityQueue?: boolean,
  fullWidth = false
) {
  const widthClass = fullWidth ? 'w-full justify-start' : '';
  if (status === 'failed') {
    return (
      <span className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[11px] font-mono font-medium bg-white text-zinc-500 border border-zinc-200 line-through whitespace-nowrap shrink-0 ${widthClass}`}>
        <AlertCircle className="w-3 h-3 text-zinc-400 shrink-0" />
        <span>Failed</span>
      </span>
    );
  }
  if (inQualityQueue) {
    if (qualityStatus === 'needs_fix') {
      return (
        <span className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[11px] font-mono font-semibold bg-amber-50 text-amber-900 border border-amber-300 whitespace-nowrap shrink-0 ${widthClass}`}>
          <AlertCircle className="w-3 h-3 text-amber-700 shrink-0" />
          <span>Needs Fix</span>
        </span>
      );
    }
    if (qualityStatus === 'quality_passed') {
      return (
        <span className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[11px] font-mono font-semibold bg-emerald-50 text-emerald-900 border border-emerald-300 whitespace-nowrap shrink-0 ${widthClass}`}>
          <CheckCircle2 className="w-3 h-3 text-emerald-700 shrink-0" />
          <span>QC Passed</span>
        </span>
      );
    }
    return (
      <span className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[11px] font-mono font-medium bg-zinc-100 text-zinc-900 border border-zinc-300 whitespace-nowrap shrink-0 ${widthClass}`}>
        <ShieldCheck className="w-3 h-3 text-zinc-700 shrink-0" />
        <span>Quality Check</span>
      </span>
    );
  }
  if (trainingStatus === 'in_training' || status === 'processing') {
    return (
      <span className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[11px] font-mono font-medium bg-zinc-100 text-black border border-zinc-300 whitespace-nowrap shrink-0 ${widthClass}`}>
        <Loader2 className="w-3 h-3 text-black animate-spin shrink-0" />
        <span>In Training</span>
      </span>
    );
  }
  if (trainingStatus === 'completed' || status === 'completed') {
    return (
      <span className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[11px] font-mono font-semibold bg-black text-white border border-black whitespace-nowrap shrink-0 ${widthClass}`}>
        <CheckCircle2 className="w-3 h-3 text-white shrink-0" />
        <span>Completed</span>
      </span>
    );
  }
  if (qualityStatus === 'quality_passed') {
    return (
      <span className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-md text-[11px] font-mono font-medium bg-zinc-100 text-black border border-zinc-300 whitespace-nowrap shrink-0 ${widthClass}`}>
        <ShieldCheck className="w-3 h-3 text-black shrink-0" />
        <span>QC Passed</span>
      </span>
    );
  }
  if (qualityStatus === 'needs_fix') {
    return (
      <span className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-md text-[11px] font-mono font-medium bg-white text-black border border-zinc-400 whitespace-nowrap shrink-0 ${widthClass}`}>
        <AlertCircle className="w-3 h-3 text-black shrink-0" />
        <span>Needs Fix</span>
      </span>
    );
  }
  return (
    <span className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-md text-[11px] font-mono font-medium bg-[#FAFAFA] text-zinc-700 border border-zinc-200 whitespace-nowrap shrink-0 ${widthClass}`}>
      <Clock className="w-3 h-3 text-zinc-500 shrink-0" />
      <span>Queued</span>
    </span>
  );
}

async function drainRemainingSerialStorageAlignment(accessToken: string): Promise<void> {
  if (!supabaseUrl || !accessToken) return;
  for (let pass = 0; pass < 80; pass += 1) {
    try {
      const res = await fetchWithNetworkRetry(
        `${supabaseUrl}/functions/v1/corpus-upload?action=align_serial_storage`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ dry_run: false, limit: 100 }),
        },
        { retries: 1, retryDelaysMs: [400], timeoutMs: 30000 }
      );
      if (!res.ok) break;
      const payload = (await res.json().catch(() => ({}))) as {
        done?: boolean;
        remaining_non_canonical?: number;
        renamed?: number;
        parked?: number;
        failed?: number;
      };
      if (
        payload.done ||
        Number(payload.remaining_non_canonical || 0) <= 0 ||
        Number(payload.failed || 0) > 0 ||
        (Number(payload.renamed || 0) === 0 && Number(payload.parked || 0) === 0)
      ) {
        break;
      }
    } catch {
      break;
    }
  }
}

interface UploadTableRowProps {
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

const UploadTableRow = React.memo<UploadTableRowProps>(function UploadTableRow({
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
  const rowSelectValue: 'queued' | 'in_training' | 'completed' | 'failed' =
    status === 'failed'
      ? 'failed'
      : trainingStatus === 'in_training' || status === 'processing'
        ? 'in_training'
        : trainingStatus === 'completed' || status === 'completed'
          ? 'completed'
          : 'queued';
  return (
    <tr
      ref={measureRowRef}
      className={`border-b border-zinc-100 last:border-b-0 transition-colors ${
        isAdmin && isSelected ? 'bg-zinc-100/80 hover:bg-zinc-100' : 'hover:bg-[#FAFAFA]'
      }`}
    >
      {/* Selection Checkbox (Admin only) */}
      {isAdmin && (
        <td className="py-3 pl-3 pr-1.5 align-middle w-8">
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
      {/* Archive / Filename */}
      <td className="py-3 px-2.5 min-w-0">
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
                className="font-semibold text-black font-mono truncate max-w-[144px] xl:max-w-[176px]"
                title={primaryFilename}
              >
                {primaryFilename}
              </span>
            </div>
            <div className="2xl:hidden text-[10px] font-mono text-zinc-400 truncate max-w-[155px] mt-0.5">
              <span className="xl:hidden">{formattedSize} · </span>
              <span>{datasetName || 'default-corpus'}</span>
            </div>
          </div>
        </div>
      </td>

      {/* Contributor (Admin view only) */}
      {showContributorColumn && (
        <td className="py-3 px-2.5 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <UserAvatar
              name={uploaderName}
              avatarUrl={uploaderAvatarUrl}
              size="xs"
              className="hidden sm:flex ring-1 ring-black/5 shrink-0"
            />
            <div className="min-w-0">
              <div
                className="font-semibold text-zinc-900 truncate max-w-[104px] xl:max-w-[128px]"
                title={uploaderName}
              >
                {uploaderName}
                {isMine && (
                  <span className="ml-1 text-[10px] text-zinc-500 font-mono">
                    (You)
                  </span>
                )}
              </div>
              {uploaderEmail && uploaderEmail !== uploaderName && (
                <div
                  className="text-[10px] text-zinc-400 font-mono truncate max-w-[104px] xl:max-w-[128px]"
                  title={uploaderEmail}
                >
                  {uploaderEmail}
                </div>
              )}
            </div>
          </div>
        </td>
      )}

      {/* Dataset & Model Version */}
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

      {/* Size */}
      <td className="hidden xl:table-cell py-3 px-2.5 font-mono text-zinc-700 whitespace-nowrap text-[11px]">
        {formattedSize}
      </td>

      {/* Status */}
      <td className="py-3 px-2.5 whitespace-nowrap">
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
            {renderStatusBadge(
              status,
              trainingStatus,
              qualityStatus,
              inQualityQueue,
              true
            )}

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

      {/* Timestamp */}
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
              Queued {queuedDateLabel}{' '}
              <span className="text-zinc-500">{queuedTimeLabel}</span>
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

      {/* Actions: Download + Training / Quality Check / Trash / Restore / Delete Forever */}
      <td className="py-3 pl-2 pr-3 text-right whitespace-nowrap shrink-0">
        {isAdmin && canManageTraining && isQualityView ? (
          <div className="inline-flex flex-col items-end gap-1">
            <div className="inline-flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => onDownload(id, storagePath, originalFilename, corpusSeq)}
                disabled={isDownloading}
                className="inline-flex items-center justify-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-semibold bg-black text-white hover:bg-zinc-800 active:scale-[0.98] transition-all disabled:opacity-45 whitespace-nowrap shrink-0"
                title="Generate 60-second signed URL and download"
              >
                {isDownloading ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin text-white shrink-0" />
                    <span>Signing...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3 h-3 text-white shrink-0" />
                    <span>Download ZIP</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => onSendToTraining(id)}
                disabled={isDeleteDisabled}
                className="group inline-flex items-center justify-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-semibold border border-zinc-900 bg-white hover:bg-zinc-100 text-black active:scale-[0.98] transition-all disabled:opacity-45 whitespace-nowrap shrink-0"
                title="Send cleaned/audited archive directly to the Training queue"
              >
                <Layers className="w-3 h-3 text-black shrink-0" />
                <span>Send to Training</span>
              </button>
            </div>
            <div className="inline-flex items-center justify-end gap-1">
              {qualityStatus !== 'quality_passed' && (
                <button
                  type="button"
                  onClick={() => onMarkQualityPassed(id)}
                  disabled={isDeleteDisabled}
                  className="group inline-flex items-center justify-center gap-1 h-6 px-2 rounded-md text-[10px] font-medium border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-zinc-800 hover:text-black active:scale-[0.98] transition-all disabled:opacity-45 whitespace-nowrap shrink-0"
                  title="Mark archive as Quality Passed"
                >
                  <CheckCircle2 className="w-3 h-3 text-zinc-600 group-hover:text-black shrink-0" />
                  <span>Mark Quality Passed</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onMoveQcToActive(id)}
                disabled={isDeleteDisabled}
                className="group inline-flex items-center justify-center gap-1 h-6 px-2 rounded-md text-[10px] font-medium border border-zinc-200 hover:border-zinc-900 bg-zinc-50/80 hover:bg-zinc-100 text-zinc-700 hover:text-black active:scale-[0.98] transition-all disabled:opacity-45 whitespace-nowrap shrink-0"
                title="Optional: move archive back to Active instead of Training"
              >
                <RotateCcw className="w-3 h-3 text-zinc-500 group-hover:text-black shrink-0" />
                <span>Move to Active</span>
              </button>
              <button
                type="button"
                onClick={() => onMoveToTrash(id)}
                disabled={isDeleteDisabled}
                className="w-6 h-6 inline-flex items-center justify-center rounded-md border border-zinc-200 hover:border-zinc-900 bg-white hover:bg-zinc-100 text-zinc-500 hover:text-black active:scale-[0.98] transition-all disabled:opacity-45 shrink-0"
                title="Move archive to Trash"
                aria-label={`Move ${originalFilename} to Trash`}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
        ) : isAdmin && canManageTraining && isTrainingView ? (
          <div className="inline-flex flex-col items-end gap-1">
            <div className="inline-flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => onDownload(id, storagePath, originalFilename, corpusSeq)}
                disabled={isDownloading}
                className="inline-flex items-center justify-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-semibold bg-black text-white hover:bg-zinc-800 active:scale-[0.98] transition-all disabled:opacity-45 whitespace-nowrap shrink-0"
                title="Generate 60-second signed URL and download"
              >
                {isDownloading ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin text-white shrink-0" />
                    <span>Signing...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3 h-3 text-white shrink-0" />
                    <span>Download ZIP</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => onMarkCompleted(id)}
                disabled={isDeleteDisabled}
                className="group inline-flex items-center justify-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-semibold border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-zinc-900 hover:text-black active:scale-[0.98] transition-all disabled:opacity-45 whitespace-nowrap shrink-0"
                title="Mark archive as Completed after training"
              >
                <CheckCircle2 className="w-3 h-3 text-zinc-700 group-hover:text-black shrink-0" />
                <span>Mark Completed</span>
              </button>
            </div>
            <div className="inline-flex items-center justify-end gap-1">
              <button
                type="button"
                onClick={() => onReturnToActive(id)}
                disabled={isDeleteDisabled}
                className="group inline-flex items-center justify-center gap-1 h-6 px-2 rounded-md text-[10px] font-medium border border-zinc-200 hover:border-zinc-900 bg-zinc-50/80 hover:bg-zinc-100 text-zinc-700 hover:text-black active:scale-[0.98] transition-all disabled:opacity-45 whitespace-nowrap shrink-0"
                title="Return archive from Training back to Active"
              >
                <RotateCcw className="w-3 h-3 text-zinc-500 group-hover:text-black shrink-0" />
                <span>Return to Active</span>
              </button>
              <button
                type="button"
                onClick={() => onMoveToTrash(id)}
                disabled={isDeleteDisabled}
                className="w-6 h-6 inline-flex items-center justify-center rounded-md border border-zinc-200 hover:border-zinc-900 bg-white hover:bg-zinc-100 text-zinc-500 hover:text-black active:scale-[0.98] transition-all disabled:opacity-45 shrink-0"
                title="Move archive to Trash"
                aria-label={`Move ${originalFilename} to Trash`}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
        ) : (
          <div className="inline-flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => onDownload(id, storagePath, originalFilename, corpusSeq)}
              disabled={isDownloading}
              aria-label={`Download ${originalFilename}`}
              className="inline-flex items-center justify-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-semibold bg-[#09090B] text-white hover:bg-zinc-800 active:scale-[0.98] transition-all disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
              title="Generate 60-second signed URL and download ZIP"
            >
              {isDownloading ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin text-white shrink-0" />
                  <span>Signing...</span>
                </>
              ) : (
                <>
                  <Download className="w-3 h-3 text-white shrink-0" />
                  <span>Download</span>
                </>
              )}
            </button>

            {isAdmin && isTrashView ? (
              <>
                <button
                  type="button"
                  onClick={() => onRestore(id)}
                  disabled={isDeleteDisabled}
                  className="group inline-flex items-center justify-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-medium border border-zinc-200 hover:border-zinc-900 bg-zinc-50/80 hover:bg-zinc-100 text-zinc-700 hover:text-black active:scale-[0.98] transition-all disabled:opacity-45 whitespace-nowrap shrink-0"
                  title="Restore archive back to active corpus"
                >
                  <RotateCcw className="w-3 h-3 text-zinc-500 group-hover:text-black shrink-0" />
                  <span>Restore</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteForeverSingle(id)}
                  disabled={isDeleteDisabled}
                  className="w-7 h-7 inline-flex items-center justify-center rounded-lg border border-red-200 hover:border-red-500 bg-white hover:bg-red-50 text-red-600 hover:text-red-700 active:scale-[0.98] transition-all disabled:opacity-45 shrink-0"
                  title="Delete permanently from Storage & Database"
                  aria-label={`Delete ${originalFilename} permanently`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            ) : isAdmin ? (
              <>
                {canManageTraining && status !== 'failed' && (
                  <button
                    type="button"
                    onClick={() => onSendToTraining(id)}
                    disabled={isDeleteDisabled}
                    aria-label="Send to Training"
                    className="group inline-flex items-center justify-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-medium border border-zinc-200 hover:border-black bg-white hover:bg-[#FAFAFA] text-zinc-700 hover:text-black active:scale-[0.98] transition-all disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                    title="Send to Training"
                  >
                    <Layers className="w-3 h-3 text-zinc-500 group-hover:text-black shrink-0" />
                    <span>Training</span>
                  </button>
                )}
                <div className="inline-flex items-center rounded-lg border border-zinc-200 bg-white divide-x divide-zinc-200 overflow-hidden shrink-0">
                  {canManageTraining && status !== 'failed' && (
                    <button
                      type="button"
                      onClick={() => onSendToQualityCheck(id)}
                      disabled={isDeleteDisabled}
                      className="w-7 h-7 inline-flex items-center justify-center text-zinc-500 hover:text-black hover:bg-zinc-100 active:scale-[0.98] transition-colors cursor-pointer disabled:opacity-45"
                      title="Send archive to Quality Check"
                      aria-label={`Send ${originalFilename} to Quality Check`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onMoveToTrash(id)}
                    disabled={isDeleteDisabled}
                    className="w-7 h-7 inline-flex items-center justify-center text-zinc-500 hover:text-black hover:bg-zinc-100 active:scale-[0.98] transition-colors cursor-pointer disabled:opacity-45"
                    title="Move archive to Trash"
                    aria-label={`Move ${originalFilename} to Trash`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            ) : null}
          </div>
        )}
      </td>
    </tr>
  );
});

interface UploadsTableProps {
  adminFilterMineOnly?: boolean;
  refreshTrigger?: number;
}

export const UploadsTable: React.FC<UploadsTableProps> = ({
  adminFilterMineOnly = false,
  refreshTrigger = 0,
}) => {
  const { user, profile, session, isProfileLoading } = useAuth();
  const isResolvingProfile = isProfileLoading && !profile;
  const isAdmin = !isResolvingProfile && String(profile?.role || '').trim().toLowerCase() === 'admin';
  const canManageTraining = Boolean(isAdmin && !adminFilterMineOnly);
  const currentUserId = user?.id ?? null;
  const cacheScope: UploadsCacheScope = canManageTraining ? 'admin_all' : 'mine';

  const initialCacheRef = useRef<{
    key: string | null;
    snapshot: ReturnType<typeof readUploadsSnapshot>;
  } | null>(null);
  if (initialCacheRef.current === null) {
    const initialKey = !isResolvingProfile && currentUserId ? `${currentUserId}:${cacheScope}` : null;
    const snap =
      !isResolvingProfile && currentUserId
        ? readUploadsSnapshot(currentUserId, cacheScope, isAdmin)
        : null;
    initialCacheRef.current = { key: initialKey, snapshot: snap };
  }

  const [uploads, setUploads] = useState<CorpusUpload[]>(
    () => initialCacheRef.current?.snapshot?.uploads ?? []
  );
  const [oversightSummary, setOversightSummary] = useState<OversightSummary>(
    () => initialCacheRef.current?.snapshot?.summary ?? EMPTY_OVERSIGHT_SUMMARY
  );
  const [currentPage, setCurrentPage] = useState<number>(0);
  const [isSelectingAllMatching, setIsSelectingAllMatching] = useState<boolean>(false);
  const [matchingSelectionHint, setMatchingSelectionHint] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(
    () => !(initialCacheRef.current?.snapshot)
  );
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadAllProgress, setDownloadAllProgress] = useState<{ done: number; total: number } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [deleteSuccessMessage, setDeleteSuccessMessage] = useState<string | null>(null);
  
  // Filtering, view scope (active vs training vs trash), sorting & search states
  const [viewScope, setViewScope] = useState<UploadViewScope>('active');
  const [sortOrder, setSortOrder] = useState<UploadSortOrder>('desc');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [contributorFilter, setContributorFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [datasetFilter, setDatasetFilter] = useState<string>('all');
  const [contributors, setContributors] = useState<ContributorSummary[]>(
    () => initialCacheRef.current?.snapshot?.contributors ?? []
  );
  const [isContributorMenuOpen, setIsContributorMenuOpen] = useState(false);
  const [isStatusMenuOpen, setIsStatusMenuOpen] = useState(false);
  const [isDatasetMenuOpen, setIsDatasetMenuOpen] = useState(false);
  const [openRowStatusMenu, setOpenRowStatusMenu] = useState<{
    uploadId: string;
    currentValue: RowStatusChoice;
    top: number;
    left: number;
    openUpwards: boolean;
  } | null>(null);

  // Bulk / selective training, trash, restore & permanent delete states
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [pendingPermanentDeleteIds, setPendingPermanentDeleteIds] = useState<string[] | null>(null);
  const [deleteProgress, setDeleteProgress] = useState<ChunkedDeleteProgress | null>(null);
  const [bulkActionMode, setBulkActionMode] = useState<
    | 'trash'
    | 'restore'
    | 'delete'
    | 'to_quality_check'
    | 'mark_quality_passed'
    | 'mark_needs_fix'
    | 'move_qc_to_active'
    | 'to_training'
    | 'mark_completed'
    | 'return_to_active'
    | null
  >(null);
  const [isCancellingDelete, setIsCancellingDelete] = useState(false);

  // Admin-only Audit Reference ZIP, Agent Key & Training Guide states
  const [auditReference, setAuditReference] = useState<AuditReferenceArchive | null>(null);
  const [loadingAuditRef, setLoadingAuditRef] = useState(false);
  const [uploadingAuditRef, setUploadingAuditRef] = useState(false);
  const [deletingAuditRef, setDeletingAuditRef] = useState(false);
  const [agentKeys, setAgentKeys] = useState<CliApiKey[]>([]);
  const [selectedAgentKeyId, setSelectedAgentKeyId] = useState<string>('');
  const [generatedAgentToken, setGeneratedAgentToken] = useState<{ keyId: string; token: string } | null>(null);
  const [generatingAgentKey, setGeneratingAgentKey] = useState(false);
  const [copyingAgentKey, setCopyingAgentKey] = useState(false);
  const [copiedAgentTarget, setCopiedAgentTarget] = useState<string | null>(null);
  const [showAgentPromptPreview, setShowAgentPromptPreview] = useState(false);
  const [showTrainingGuideModal, setShowTrainingGuideModal] = useState(false);

  const tableContainerRef = useRef<HTMLDivElement>(null);
  const contributorDropdownRef = useRef<HTMLDivElement>(null);
  const statusDropdownRef = useRef<HTMLDivElement>(null);
  const datasetDropdownRef = useRef<HTMLDivElement>(null);
  const auditRefInputRef = useRef<HTMLInputElement>(null);
  const measureRowRef = useRef<HTMLTableRowElement>(null);
  const downloadAllAbortRef = useRef<AbortController | null>(null);
  const deleteAbortRef = useRef<AbortController | null>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement>(null);
  const scrollRafRef = useRef<number | null>(null);
  const hydratedCacheKeyRef = useRef<string | null>(
    initialCacheRef.current?.snapshot ? initialCacheRef.current.key : null
  );
  const uploadsCountRef = useRef<number>(
    initialCacheRef.current?.snapshot?.uploads.length ?? 0
  );
  uploadsCountRef.current = uploads.length;
  const contributorsRef = useRef<ContributorSummary[]>(
    initialCacheRef.current?.snapshot?.contributors ?? []
  );
  contributorsRef.current = contributors;
  const contributorsLoadedRef = useRef<boolean>(false);
  const lastContributorsRefreshAtRef = useRef<number>(0);
  const isRefreshingContributorsRef = useRef<boolean>(false);
  const fetchSeqRef = useRef<number>(0);
  const accessTokenRef = useRef<string | null>(session?.access_token ?? null);
  accessTokenRef.current = session?.access_token ?? null;

  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(500);
  const [measuredRowHeight, setMeasuredRowHeight] = useState<number>(58);

  useEffect(() => {
    return () => {
      downloadAllAbortRef.current?.abort();
      deleteAbortRef.current?.abort();
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isContributorMenuOpen && !isStatusMenuOpen && !isDatasetMenuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        isContributorMenuOpen &&
        contributorDropdownRef.current &&
        !contributorDropdownRef.current.contains(target)
      ) {
        setIsContributorMenuOpen(false);
      }
      if (
        isStatusMenuOpen &&
        statusDropdownRef.current &&
        !statusDropdownRef.current.contains(target)
      ) {
        setIsStatusMenuOpen(false);
      }
      if (
        isDatasetMenuOpen &&
        datasetDropdownRef.current &&
        !datasetDropdownRef.current.contains(target)
      ) {
        setIsDatasetMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsContributorMenuOpen(false);
        setIsStatusMenuOpen(false);
        setIsDatasetMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isContributorMenuOpen, isStatusMenuOpen, isDatasetMenuOpen]);

  useEffect(() => {
    const el = tableContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const updateHeight = () => {
      const h = el.clientHeight;
      if (h > 0) setViewportHeight(h);
    };
    updateHeight();

    const ro = new ResizeObserver(updateHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const handleTableScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    setOpenRowStatusMenu(null);
    const el = e.currentTarget;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      setScrollTop(el.scrollTop);
    });
  }, []);

  useEffect(() => {
    if (!openRowStatusMenu) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest('[data-row-status-menu="true"]') ||
        target?.closest('[data-row-status-trigger="true"]')
      ) {
        return;
      }
      setOpenRowStatusMenu(null);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenRowStatusMenu(null);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openRowStatusMenu]);

  const handleOpenRowStatusMenu = useCallback(
    (uploadId: string, currentValue: RowStatusChoice, anchorEl: HTMLButtonElement) => {
      setOpenRowStatusMenu((prev) => {
        if (prev?.uploadId === uploadId) return null;
        const rect = anchorEl.getBoundingClientRect();
        const menuWidth = 196;
        const menuHeightEst = 216;
        const openUpwards = window.innerHeight - rect.bottom < menuHeightEst && rect.top > menuHeightEst;
        const top = openUpwards ? rect.top - 6 : rect.bottom + 6;
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8));
        return { uploadId, currentValue, top, left, openUpwards };
      });
    },
    []
  );

  // Immediately hydrate per-user/per-scope SWR cache on user/role/view-mode changes
  useEffect(() => {
    if (isResolvingProfile || !currentUserId) return;
    const nextCacheKey = `${currentUserId}:${cacheScope}`;
    if (hydratedCacheKeyRef.current === nextCacheKey) return;
    hydratedCacheKeyRef.current = nextCacheKey;
    contributorsLoadedRef.current = false;
    setCurrentPage(0);
    setMatchingSelectionHint(null);

    const snapshot = readUploadsSnapshot(currentUserId, cacheScope, isAdmin);
    if (snapshot) {
      setUploads(snapshot.uploads);
      setContributors(snapshot.contributors);
      setOversightSummary(snapshot.summary ?? EMPTY_OVERSIGHT_SUMMARY);
      setLoading(false);
    } else {
      setUploads([]);
      setContributors([]);
      setOversightSummary(EMPTY_OVERSIGHT_SUMMARY);
      setLoading(true);
    }
  }, [currentUserId, cacheScope, isAdmin, isResolvingProfile]);

  const effectiveViewScope: UploadViewScope = !isAdmin
    ? 'active'
    : canManageTraining
      ? viewScope
      : viewScope === 'trash'
        ? 'trash'
        : 'active';

  const matchingContributorIds = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    if (!q || !canManageTraining || contributors.length === 0) return null;
    const ids = contributors
      .filter(
        (c) =>
          (c.full_name || '').toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q)
      )
      .map((c) => c.id);
    return ids.length > 0 ? ids : null;
  }, [deferredSearchQuery, canManageTraining, contributors]);

  const fetchEdgeContributorsList = useCallback(async (): Promise<ContributorSummary[] | null> => {
    if (!supabaseUrl) return null;
    let accessToken = accessTokenRef.current;
    if (!accessToken) {
      const { data: sessionData } = await supabase.auth.getSession();
      accessToken = sessionData?.session?.access_token ?? null;
    }
    if (!accessToken) return null;

    const url = `${supabaseUrl}/functions/v1/corpus-upload?action=contributors`;
    let res = await fetchWithNetworkRetry(
      url,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
      { retries: 2, retryDelaysMs: [300, 900], timeoutMs: 10000 }
    );

    if (res.status === 401) {
      const { data: refreshed } = await supabase.auth.refreshSession().catch(() => ({
        data: { session: null },
      }));
      const freshToken = refreshed?.session?.access_token ?? null;
      if (freshToken && freshToken !== accessToken) {
        res = await fetchWithNetworkRetry(
          url,
          {
            headers: {
              Authorization: `Bearer ${freshToken}`,
            },
          },
          { retries: 1, retryDelaysMs: [350], timeoutMs: 10000 }
        );
      }
    }

    if (!res.ok) return null;

    const payload = (await res.json()) as { contributors?: ContributorSummary[] };
    const list = Array.isArray(payload.contributors) ? payload.contributors : [];
    warmAvatarCacheList(list.map((c) => c.avatar_url));
    return list;
  }, []);

  // Immediately mirror local profile updates (name / avatar) into contributor picker and rows
  useEffect(() => {
    if (!currentUserId || !profile) return;
    const nextAvatarUrl = profile.avatar_url ?? null;
    const nextFullName = profile.full_name ?? null;

    setContributors((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const updated = prev.map((c) => {
        if (c.id !== currentUserId) return c;
        if ((c.avatar_url ?? null) === nextAvatarUrl && (c.full_name ?? null) === nextFullName) {
          return c;
        }
        changed = true;
        return {
          ...c,
          full_name: nextFullName,
          avatar_url: nextAvatarUrl,
        };
      });
      return changed ? updated : prev;
    });

    setUploads((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const updated = prev.map((u) => {
        if (u.uploaded_by !== currentUserId) return u;
        const currentProfile = u.uploader_profile;
        if (
          currentProfile &&
          (currentProfile.avatar_url ?? null) === nextAvatarUrl &&
          (currentProfile.full_name ?? null) === nextFullName
        ) {
          return u;
        }
        changed = true;
        return {
          ...u,
          uploader_profile: {
            id: currentUserId,
            email: currentProfile?.email ?? user?.email ?? null,
            full_name: nextFullName,
            avatar_url: nextAvatarUrl,
            role: currentProfile?.role ?? profile.role,
          },
        };
      });
      return changed ? updated : prev;
    });
  }, [currentUserId, profile?.full_name, profile?.avatar_url, profile?.role, user?.email]);

  const refreshContributorsDirectory = useCallback(
    async (force = false) => {
      if (!isAdmin || adminFilterMineOnly || isRefreshingContributorsRef.current) return;
      const now = Date.now();
      if (!force && now - lastContributorsRefreshAtRef.current < 5000) return;

      isRefreshingContributorsRef.current = true;
      try {
        const list = await fetchEdgeContributorsList();
        if (!list) return;
        lastContributorsRefreshAtRef.current = Date.now();
        contributorsLoadedRef.current = true;
        const profileMap = buildProfileMapFromContributors(list);
        setContributors(list);
        emitContributorsLeaderboardSync(list);
        setUploads((prev) =>
          prev.map((u) => ({
            ...u,
            uploader_profile: profileMap.get(u.uploaded_by) || u.uploader_profile || null,
          }))
        );
      } catch (err) {
        console.warn('Could not refresh contributor directory:', err);
      } finally {
        isRefreshingContributorsRef.current = false;
      }
    },
    [isAdmin, adminFilterMineOnly, fetchEdgeContributorsList]
  );

  // Fetch only the active page (100 rows) + O(1)-backed summary counts via indexed RPCs
  const fetchUploadsCore = useCallback(
    async (forceContributors = false) => {
      if (!currentUserId || isResolvingProfile) return;

      const requestSeq = ++fetchSeqRef.current;
      const activeScope: UploadsCacheScope = isAdmin && !adminFilterMineOnly ? 'admin_all' : 'mine';
      const hasExistingRows = uploadsCountRef.current > 0;
      if (!hasExistingRows) {
        setLoading(true);
      }
      setIsRefreshing(true);
      setErrorMessage(null);

      try {
        const mineOnly = !isAdmin || adminFilterMineOnly;
        const activeContributorId =
          canManageTraining && contributorFilter !== 'all' ? contributorFilter : null;
        const trimmedSearch = deferredSearchQuery.trim();
        const shouldFetchContributors =
          Boolean(isAdmin && !adminFilterMineOnly) &&
          (forceContributors || !contributorsLoadedRef.current || contributorsRef.current.length === 0);

        const fetchContributorDirectory = async (): Promise<{
          fetched: boolean;
          loadedFromEdge: boolean;
          list: ContributorSummary[];
          profileMap: Map<string, UserProfile>;
        }> => {
          const profileMap = buildProfileMapFromContributors(contributorsRef.current);
          if (!isAdmin || adminFilterMineOnly) {
            return { fetched: false, loadedFromEdge: false, list: [], profileMap: new Map() };
          }
          if (!shouldFetchContributors || !supabaseUrl) {
            return {
              fetched: false,
              loadedFromEdge: false,
              list: contributorsRef.current,
              profileMap,
            };
          }
          try {
            const list = await fetchEdgeContributorsList();
            if (!list) {
              return {
                fetched: true,
                loadedFromEdge: false,
                list: contributorsRef.current,
                profileMap,
              };
            }
            lastContributorsRefreshAtRef.current = Date.now();
            return {
              fetched: true,
              loadedFromEdge: true,
              list,
              profileMap: buildProfileMapFromContributors(list),
            };
          } catch (dirErr) {
            console.warn('Could not load contributor email directory, falling back to profiles table:', dirErr);
            return {
              fetched: true,
              loadedFromEdge: false,
              list: contributorsRef.current,
              profileMap,
            };
          }
        };

        const fetchCurrentUploadPage = async (): Promise<CorpusUpload[]> => {
          return runQueryWithRetry(
            async () => {
              const { data, error } = await supabase.rpc('list_corpus_uploads_page', {
                p_scope: effectiveViewScope,
                p_mine_only: mineOnly,
                p_include_all_non_trashed_in_active: !canManageTraining,
                p_contributor_id: activeContributorId,
                p_status_filter: statusFilter,
                p_dataset_name: datasetFilter,
                p_search: trimmedSearch,
                p_matching_contributor_ids: matchingContributorIds,
                p_sort_order: sortOrder,
                p_limit: SERVER_PAGE_SIZE,
                p_offset: currentPage * SERVER_PAGE_SIZE,
              });
              if (error) {
                throw error;
              }
              return (data || []) as CorpusUpload[];
            },
            { retries: 2, retryDelaysMs: [600, 1400] }
          );
        };

        const fetchOversightSummary = async (): Promise<OversightSummary> => {
          const data = await runQueryWithRetry(
            async () => {
              const { data: rpcData, error } = await supabase.rpc('get_corpus_oversight_summary', {
                p_scope: effectiveViewScope,
                p_mine_only: mineOnly,
                p_include_all_non_trashed_in_active: !canManageTraining,
                p_contributor_id: activeContributorId,
                p_status_filter: statusFilter,
                p_dataset_name: datasetFilter,
                p_search: trimmedSearch,
                p_matching_contributor_ids: matchingContributorIds,
              });
              if (error) {
                throw error;
              }
              return rpcData;
            },
            { retries: 2, retryDelaysMs: [600, 1400] }
          );
          if (!data || typeof data !== 'object') {
            return EMPTY_OVERSIGHT_SUMMARY;
          }
          const raw = data as Partial<OversightSummary>;
          return {
            tab_counts: {
              active: Number(raw.tab_counts?.active || 0),
              quality_check: Number(raw.tab_counts?.quality_check || 0),
              training: Number(raw.tab_counts?.training || 0),
              trashed: Number(raw.tab_counts?.trashed || 0),
            },
            status_counts: {
              all: Number(raw.status_counts?.all || 0),
              queued: Number(raw.status_counts?.queued || 0),
              in_quality_check: Number(raw.status_counts?.in_quality_check || 0),
              needs_fix: Number(raw.status_counts?.needs_fix || 0),
              quality_passed: Number(raw.status_counts?.quality_passed || 0),
              in_training: Number(raw.status_counts?.in_training || 0),
              completed: Number(raw.status_counts?.completed || 0),
              failed: Number(raw.status_counts?.failed || 0),
            },
            filtered_total: Number(raw.filtered_total || 0),
            datasets: Array.isArray(raw.datasets)
              ? raw.datasets.filter((d): d is string => typeof d === 'string')
              : [],
          };
        };

        const [uploadRows, summaryData, contributorResult] = await Promise.all([
          fetchCurrentUploadPage(),
          fetchOversightSummary(),
          fetchContributorDirectory(),
        ]);

        if (requestSeq !== fetchSeqRef.current) return;

        // Clamp page index if deletions shrunk the total below currentPage * SERVER_PAGE_SIZE
        if (currentPage > 0) {
          if (summaryData.filtered_total === 0) {
            setCurrentPage(0);
          } else if (currentPage * SERVER_PAGE_SIZE >= summaryData.filtered_total) {
            setCurrentPage(
              Math.max(0, Math.ceil(summaryData.filtered_total / SERVER_PAGE_SIZE) - 1)
            );
          }
        }

        const isDefaultLandingView =
          currentPage === 0 &&
          effectiveViewScope === 'active' &&
          sortOrder === 'desc' &&
          contributorFilter === 'all' &&
          statusFilter === 'all' &&
          datasetFilter === 'all' &&
          trimmedSearch === '';

        setOversightSummary(summaryData);

        if (isAdmin && !adminFilterMineOnly) {
          const profileMap = contributorResult.profileMap;
          const nextContributors = contributorResult.list;
          if (contributorResult.loadedFromEdge) {
            contributorsLoadedRef.current = true;
          }

          // Supplement any missing profiles for only the current page (<= 100 rows)
          const missingIds = Array.from(
            new Set(uploadRows.map((r) => r.uploaded_by).filter((uid) => !profileMap.has(uid)))
          );
          if (missingIds.length > 0) {
            const { data: missingProfiles } = await supabase
              .from('profiles')
              .select('id, email, full_name, avatar_url, role')
              .in('id', missingIds);
            if (requestSeq !== fetchSeqRef.current) return;
            for (const p of (missingProfiles || []) as UserProfile[]) {
              profileMap.set(p.id, p);
            }
          }

          const enriched = uploadRows.map((upload) => ({
            ...upload,
            uploader_profile: profileMap.get(upload.uploaded_by) || null,
          }));

          if (contributorResult.fetched) {
            setContributors(nextContributors);
            emitContributorsLeaderboardSync(nextContributors);
          }
          setUploads(enriched);
          if (isDefaultLandingView) {
            writeUploadsSnapshot({
              userId: currentUserId,
              scope: activeScope,
              isAdmin,
              uploads: enriched,
              contributors: nextContributors,
              summary: summaryData,
            });
          }
        } else {
          setContributors([]);
          setUploads(uploadRows);
          if (isDefaultLandingView) {
            writeUploadsSnapshot({
              userId: currentUserId,
              scope: activeScope,
              isAdmin,
              uploads: uploadRows,
              contributors: [],
              summary: summaryData,
            });
          }
        }
      } catch (err) {
        if (requestSeq !== fetchSeqRef.current) return;
        console.error('Error fetching corpus uploads:', err);
        setErrorMessage(formatNetworkAwareError(err, 'Failed to fetch uploads.'));
      } finally {
        if (requestSeq === fetchSeqRef.current) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [
      currentUserId,
      isAdmin,
      isResolvingProfile,
      adminFilterMineOnly,
      canManageTraining,
      effectiveViewScope,
      contributorFilter,
      statusFilter,
      datasetFilter,
      deferredSearchQuery,
      matchingContributorIds,
      sortOrder,
      currentPage,
      fetchEdgeContributorsList,
    ]
  );

  const fetchUploads = useCallback(() => fetchUploadsCore(false), [fetchUploadsCore]);
  const handleManualRefresh = useCallback(() => {
    void fetchUploadsCore(true);
  }, [fetchUploadsCore]);

  const autoAlignCheckedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!canManageTraining || loading || effectiveViewScope !== 'active' || uploads.length === 0) {
      return;
    }
    const token = accessTokenRef.current;
    if (!token || autoAlignCheckedRef.current === currentUserId) return;
    const hasDriftedRow = uploads.some((row) => {
      if (row.is_trashed || row.status === 'failed' || !row.corpus_seq || row.corpus_seq < 1) {
        return false;
      }
      const expectedSuffix = `/corpus_${String(row.corpus_seq).padStart(6, '0')}.zip`;
      return !String(row.storage_path || '').endsWith(expectedSuffix);
    });
    if (!hasDriftedRow) return;
    autoAlignCheckedRef.current = currentUserId || 'admin';
    void drainRemainingSerialStorageAlignment(token).then(() => fetchUploadsCore(true));
  }, [canManageTraining, currentUserId, effectiveViewScope, fetchUploadsCore, loading, uploads]);

  useEffect(() => {
    fetchUploads();

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let profileDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel('corpus_uploads_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'corpus_uploads' },
        () => {
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            void fetchUploadsCore(true);
          }, 2500);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        () => {
          if (profileDebounceTimer) clearTimeout(profileDebounceTimer);
          profileDebounceTimer = setTimeout(() => {
            void refreshContributorsDirectory(true);
          }, 400);
        }
      )
      .subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      if (profileDebounceTimer) clearTimeout(profileDebounceTimer);
      supabase.removeChannel(channel);
    };
  }, [fetchUploads, fetchUploadsCore, refreshContributorsDirectory, refreshTrigger]);

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const safeFilename = (filename || 'corpus.zip')
      .replace(/[/\\]/g, '_')
      .replace(/[^a-zA-Z0-9._-]/g, '_');
    const blobUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = safeFilename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(blobUrl);
  };

  // Download ZIP using Supabase createSignedUrl(storage_path, 60)
  const handleDownloadRow = useCallback(
    async (
      uploadId: string,
      storagePath: string,
      originalFilename: string,
      corpusSeq: number | null = null
    ) => {
      setDownloadingId(uploadId);
      setErrorMessage(null);

      try {
        if (
          !storagePath ||
          /(^|\/)\.\.(\/|$)/.test(storagePath) ||
          (!isAdmin && user && !storagePath.toLowerCase().startsWith(`${user.id.toLowerCase()}/`))
        ) {
          throw new Error('Blocked unsafe or unauthorized archive path.');
        }

        const { data, error } = await supabase.storage
          .from(BUCKET_NAME)
          .createSignedUrl(storagePath, 60);

        if (error || !data?.signedUrl) {
          throw new Error(error?.message || 'Failed to generate signed download URL');
        }

        const response = await fetch(data.signedUrl);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status} while downloading archive`);
        }
        const blob = await response.blob();
        const downloadName =
          canManageTraining &&
          typeof corpusSeq === 'number' &&
          Number.isInteger(corpusSeq) &&
          corpusSeq > 0
            ? `corpus_${String(corpusSeq).padStart(6, '0')}.zip`
            : originalFilename;
        triggerBlobDownload(blob, downloadName);
      } catch (err) {
        console.error('Download error:', err);
        setErrorMessage(
          err instanceof Error
            ? `Download failed: ${err.message}`
            : 'Failed to download corpus archive.'
        );
      } finally {
        setDownloadingId(null);
      }
    },
    [isAdmin, canManageTraining, user]
  );

  const handleCancelDownloadAll = () => {
    downloadAllAbortRef.current?.abort();
  };

  const handleDownloadAll = async () => {
    if (filteredTotal === 0 || downloadAllProgress) return;
    if (filteredTotal > MAX_DOWNLOAD_ALL_ARCHIVES) {
      setErrorMessage(
        `Download All is capped at ${MAX_DOWNLOAD_ALL_ARCHIVES.toLocaleString()} archives in the browser. Filter by contributor, dataset, or use the CLI to pull large datasets.`
      );
      return;
    }

    const controller = new AbortController();
    downloadAllAbortRef.current = controller;
    setErrorMessage(null);
    setDownloadAllProgress({ done: 0, total: filteredTotal });

    try {
      let allMatchingRows: CorpusUpload[];
      if (currentPage === 0 && uploads.length >= filteredTotal && uploads.length > 0) {
        allMatchingRows = uploads;
      } else {
        const pageOffsets: number[] = [];
        const fetchPageSize = 500;
        for (let off = 0; off < filteredTotal; off += fetchPageSize) {
          pageOffsets.push(off);
        }
        const fetchedChunks = await Promise.all(
          pageOffsets.map(async (off) => {
            const { data, error } = await supabase.rpc('list_corpus_uploads_page', {
              p_scope: effectiveViewScope,
              p_mine_only: !isAdmin || adminFilterMineOnly,
              p_include_all_non_trashed_in_active: !canManageTraining,
              p_contributor_id:
                canManageTraining && contributorFilter !== 'all' ? contributorFilter : null,
              p_status_filter: statusFilter,
              p_dataset_name: datasetFilter,
              p_search: deferredSearchQuery.trim(),
              p_matching_contributor_ids: matchingContributorIds,
              p_sort_order: 'asc',
              p_limit: fetchPageSize,
              p_offset: off,
            });
            if (error) throw error;
            return (data || []) as CorpusUpload[];
          })
        );
        allMatchingRows = ([] as CorpusUpload[]).concat(...fetchedChunks);
      }
      if (controller.signal.aborted) return;

      // Order chronologically (#1..#N) inside the combined archive
      const targets = sortUploadsForDisplay(allMatchingRows, {
        sortOrder: 'asc',
        trashView: effectiveViewScope,
      });
      const downloadSerialById = computeSequentialSerialMap(targets, 'asc');
      setDownloadAllProgress({ done: 0, total: targets.length });

      // 1. Batch-sign URLs in chunks of 100 with a 5-minute TTL
      const signedUrlByPath = new Map<string, string>();
      const signFailures: string[] = [];
      const SIGN_CHUNK = 100;

      for (let i = 0; i < targets.length; i += SIGN_CHUNK) {
        if (controller.signal.aborted) return;
        const chunkPaths = Array.from(new Set(targets.slice(i, i + SIGN_CHUNK).map((t) => t.storage_path)));
        const { data: signedList, error: signErr } = await supabase.storage
          .from(BUCKET_NAME)
          .createSignedUrls(chunkPaths, 300);

        if (signErr) {
          throw new Error(signErr.message || 'Failed to generate signed download URLs');
        }
        for (const item of signedList || []) {
          if (item.path && item.signedUrl) {
            signedUrlByPath.set(item.path, item.signedUrl);
          } else if (item.path) {
            signFailures.push(item.path);
          }
        }
      }

      // 2. Download all archives concurrently (bounded pool of 8)
      const CONCURRENCY = 8;
      const downloadedBytes = new Array<Uint8Array | null>(targets.length).fill(null);
      const failures: string[] = [...signFailures];
      let cursor = 0;
      let done = 0;

      const worker = async () => {
        while (cursor < targets.length && !controller.signal.aborted) {
          const idx = cursor++;
          const upload = targets[idx];
          const url = signedUrlByPath.get(upload.storage_path);
          if (!url) {
            done += 1;
            setDownloadAllProgress({ done, total: targets.length });
            continue;
          }
          try {
            const res = await fetch(url, { signal: controller.signal });
            if (!res.ok) {
              throw new Error(`HTTP ${res.status}`);
            }
            downloadedBytes[idx] = new Uint8Array(await res.arrayBuffer());
          } catch (err) {
            if (controller.signal.aborted) return;
            failures.push(upload.original_filename || upload.batch_id);
            console.warn(`Failed downloading ${upload.original_filename}:`, err);
          } finally {
            if (!controller.signal.aborted) {
              done += 1;
              setDownloadAllProgress({ done, total: targets.length });
            }
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () => worker())
      );
      if (controller.signal.aborted) return;

      // 3. Assemble combined ZIP with unique corpus_XXXXXX.zip filenames
      const usedNames = new Set<string>();
      const entries: ZipBundleEntry[] = [];
      for (let idx = 0; idx < targets.length; idx++) {
        const bytes = downloadedBytes[idx];
        if (!bytes) continue;
        const upload = targets[idx];
        const serial = canManageTraining
          ? typeof upload.corpus_seq === 'number' && upload.corpus_seq > 0
            ? upload.corpus_seq
            : downloadSerialById.get(upload.id)
          : typeof upload.contributor_seq === 'number' && upload.contributor_seq > 0
            ? upload.contributor_seq
            : downloadSerialById.get(upload.id);
        let entryName =
          typeof serial === 'number' && serial > 0
            ? `corpus_${String(serial).padStart(6, '0')}.zip`
            : `corpus_${upload.batch_id}.zip`;
        if (usedNames.has(entryName)) {
          entryName = `corpus_${String(serial ?? 0).padStart(6, '0')}_${upload.batch_id.slice(0, 8)}.zip`;
        }
        usedNames.add(entryName);
        entries.push({ name: entryName, bytes });
      }

      if (entries.length === 0) {
        throw new Error('Could not download any corpus archives.');
      }

      const zipBlob = buildStoreZipBlob(entries);
      const isFiltered = Boolean(searchQuery || statusFilter !== 'all' || datasetFilter !== 'all');
      const bundleFilename = isFiltered
        ? `craftly-corpus-filtered-${entries.length}.zip`
        : `craftly-corpus-all-${entries.length}.zip`;
      triggerBlobDownload(zipBlob, bundleFilename);

      if (failures.length > 0) {
        setErrorMessage(
          `Downloaded ${entries.length}/${targets.length} archives; ${failures.length} failed (${failures.slice(0, 3).join(', ')}).`
        );
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error('Download all error:', err);
      setErrorMessage(
        err instanceof Error
          ? `Bulk download failed: ${err.message}`
          : 'Failed to download all corpus archives.'
      );
    } finally {
      if (downloadAllAbortRef.current === controller) {
        downloadAllAbortRef.current = null;
      }
      setDownloadAllProgress(null);
    }
  };

  const handleUpdateStatus = useCallback(
    async (uploadId: string, newValue: 'queued' | 'in_training' | 'completed' | 'failed') => {
      if (!canManageTraining) return;
      try {
        setErrorMessage(null);
        if (newValue === 'failed') {
          const { error } = await supabase
            .from('corpus_uploads')
            .update({
              status: 'failed',
              training_status: 'none',
              training_queued_at: null,
              training_queued_by: null,
            })
            .eq('id', uploadId);

          if (error) throw error;
        } else {
          if (!supabaseUrl) {
            throw new Error('Supabase URL is not configured.');
          }
          const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
          const accessToken = sessionData?.session?.access_token;
          if (sessionErr || !accessToken) {
            throw new Error('Your session has expired. Please sign in again.');
          }
          const nextTrainingStatus: TrainingStatus =
            newValue === 'in_training'
              ? 'in_training'
              : newValue === 'completed'
                ? 'completed'
                : 'none';
          const res = await fetch(`${supabaseUrl}/functions/v1/corpus-upload?action=training_status`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              uploadIds: [uploadId],
              trainingStatus: nextTrainingStatus,
            }),
          });
          const payload = (await res.json().catch(() => ({}))) as {
            error?: string;
            errors?: { id: string; reason: string }[];
          };
          if (!res.ok) {
            throw new Error(
              payload.error ||
                payload.errors?.[0]?.reason ||
                `Request failed with HTTP ${res.status}`
            );
          }
        }
        await fetchUploads();
      } catch (err) {
        console.error('Status update error:', err);
        setErrorMessage(err instanceof Error ? err.message : 'Could not update status');
      }
    },
    [canManageTraining, fetchUploads]
  );

  const uniqueDatasets = useMemo(() => {
    const merged = new Set(oversightSummary.datasets);
    for (const u of uploads) {
      if (u.dataset_name) merged.add(u.dataset_name);
    }
    return Array.from(merged).sort((a, b) => a.localeCompare(b));
  }, [oversightSummary.datasets, uploads]);

  const effectiveContributors = useMemo(
    () =>
      !currentUserId || !profile
        ? contributors
        : contributors.map((c) =>
            c.id === currentUserId
              ? {
                  ...c,
                  full_name: profile.full_name ?? c.full_name,
                  avatar_url: profile.avatar_url ?? null,
                }
              : c
          ),
    [contributors, currentUserId, profile]
  );

  const contributorSections = useMemo(() => {
    const { regularContributors, adminContributors } = groupContributorsByRole(effectiveContributors);
    return [
      { key: 'contributors', label: 'Contributors', items: regularContributors, isAdminSection: false },
      { key: 'admins', label: 'Admins', items: adminContributors, isAdminSection: true },
    ].filter((sec) => sec.items.length > 0);
  }, [effectiveContributors]);

  const selectedContributor = useMemo(
    () =>
      contributorFilter === 'all'
        ? null
        : effectiveContributors.find((c) => c.id === contributorFilter) ?? null,
    [effectiveContributors, contributorFilter]
  );

  // Precompute display labels once per uploads fetch so selection toggles never re-run Date/Intl formatters
  const uploadDisplayById = useMemo(() => {
    const paginatedFallback = computePaginatedSerialMap(
      uploads,
      oversightSummary.filtered_total,
      currentPage * SERVER_PAGE_SIZE,
      sortOrder
    );
    const map = new Map<
      string,
      {
        displaySerial: number;
        primaryFilename: string;
        uploaderName: string;
        uploaderAvatarUrl: string | null;
        formattedSize: string;
        dateLabel: string;
        timeLabel: string;
        trashedDateLabel: string | null;
        trashedTimeLabel: string | null;
        queuedDateLabel: string | null;
        queuedTimeLabel: string | null;
        qualityQueuedDateLabel: string | null;
        qualityQueuedTimeLabel: string | null;
      }
    >();
    for (const item of uploads) {
      const archiveDisplay = resolveArchiveDisplayInfo(item, {
        isAdminOversight: canManageTraining,
        fallbackSerial: paginatedFallback.get(item.id) ?? 1,
      });
      const isLiveCurrentUser = Boolean(currentUserId && item.uploaded_by === currentUserId);
      const uploaderName =
        (isLiveCurrentUser && profile?.full_name) ||
        item.uploader_profile?.full_name ||
        item.uploader_profile?.email ||
        `User ${item.uploaded_by.slice(0, 8)}`;
      const uploaderAvatarUrl = isLiveCurrentUser
        ? profile?.avatar_url ?? item.uploader_profile?.avatar_url ?? null
        : item.uploader_profile?.avatar_url ?? null;
      const { dateLabel, timeLabel } = formatUploadTimestamp(item.created_at);
      const trashedFmt = item.trashed_at ? formatUploadTimestamp(item.trashed_at) : null;
      const queuedFmt = item.training_queued_at ? formatUploadTimestamp(item.training_queued_at) : null;
      const qualityQueuedFmt = item.quality_queued_at
        ? formatUploadTimestamp(item.quality_queued_at)
        : null;
      map.set(item.id, {
        displaySerial: archiveDisplay.displaySerial,
        primaryFilename: archiveDisplay.primaryFilename,
        uploaderName,
        uploaderAvatarUrl,
        formattedSize: formatBytes(item.file_size_bytes),
        dateLabel,
        timeLabel,
        trashedDateLabel: trashedFmt?.dateLabel ?? null,
        trashedTimeLabel: trashedFmt?.timeLabel ?? null,
        queuedDateLabel: queuedFmt?.dateLabel ?? null,
        queuedTimeLabel: queuedFmt?.timeLabel ?? null,
        qualityQueuedDateLabel: qualityQueuedFmt?.dateLabel ?? null,
        qualityQueuedTimeLabel: qualityQueuedFmt?.timeLabel ?? null,
      });
    }
    return map;
  }, [
    uploads,
    oversightSummary.filtered_total,
    currentPage,
    sortOrder,
    canManageTraining,
    currentUserId,
    profile?.full_name,
    profile?.avatar_url,
  ]);

  useEffect(() => {
    if (!isAdmin && viewScope !== 'active') {
      setViewScope('active');
      setCurrentPage(0);
      setSelectedIds(new Set());
    } else if (!canManageTraining && (viewScope === 'training' || viewScope === 'quality_check')) {
      setViewScope('active');
      setCurrentPage(0);
      setSelectedIds(new Set());
    }
  }, [isAdmin, canManageTraining, viewScope]);

  const activeCount = oversightSummary.tab_counts.active;
  const qualityCheckCount = oversightSummary.tab_counts.quality_check;
  const trainingCount = oversightSummary.tab_counts.training;
  const trashedCount = oversightSummary.tab_counts.trashed;
  const filteredTotal = oversightSummary.filtered_total;
  const totalPages = Math.max(1, Math.ceil(filteredTotal / SERVER_PAGE_SIZE));

  const statusFilterOptions = useMemo(() => {
    const sc = oversightSummary.status_counts;
    const defs = [
      { value: 'all', label: 'All Statuses', count: sc.all },
      { value: 'queued', label: 'Queued', count: sc.queued },
      ...(canManageTraining
        ? [
            { value: 'in_quality_check', label: 'Quality Check', count: sc.in_quality_check },
            { value: 'needs_fix', label: 'Needs Fix', count: sc.needs_fix },
            { value: 'quality_passed', label: 'QC Passed', count: sc.quality_passed },
          ]
        : []),
      { value: 'in_training', label: 'In Training', count: sc.in_training },
      { value: 'completed', label: 'Completed', count: sc.completed },
      { value: 'failed', label: 'Failed', count: sc.failed },
    ];
    return defs;
  }, [canManageTraining, oversightSummary.status_counts]);

  const selectedStatusOption = useMemo(
    () => statusFilterOptions.find((opt) => opt.value === statusFilter) ?? statusFilterOptions[0],
    [statusFilterOptions, statusFilter]
  );

  const hasSecondaryFilters = Boolean(
    deferredSearchQuery.trim() ||
      (canManageTraining && contributorFilter !== 'all') ||
      statusFilter !== 'all' ||
      datasetFilter !== 'all'
  );

  // Server already filtered & sorted the active page slice (<= SERVER_PAGE_SIZE rows)
  const filteredUploads = uploads;

  const serialById = useMemo(() => {
    const paginated = computePaginatedSerialMap(
      filteredUploads,
      filteredTotal,
      currentPage * SERVER_PAGE_SIZE,
      sortOrder
    );
    const map = new Map<string, number>();
    for (const u of filteredUploads) {
      const fallback = paginated.get(u.id) ?? 1;
      if (canManageTraining) {
        map.set(
          u.id,
          typeof u.corpus_seq === 'number' && Number.isInteger(u.corpus_seq) && u.corpus_seq > 0
            ? u.corpus_seq
            : fallback
        );
      } else {
        map.set(
          u.id,
          typeof u.contributor_seq === 'number' &&
            Number.isInteger(u.contributor_seq) &&
            u.contributor_seq > 0
            ? u.contributor_seq
            : fallback
        );
      }
    }
    return map;
  }, [filteredUploads, filteredTotal, currentPage, sortOrder, canManageTraining]);

  useEffect(() => {
    if (tableContainerRef.current) {
      tableContainerRef.current.scrollTop = 0;
    }
    setScrollTop(0);
  }, [deferredSearchQuery, contributorFilter, statusFilter, datasetFilter, adminFilterMineOnly, sortOrder, currentPage]);

  const visibleIds = useMemo(() => filteredUploads.map((u) => u.id), [filteredUploads]);
  const { visibleSelectedCount, allVisibleSelected } = useMemo(
    () => getVisibleSelectionStats(selectedIds, visibleIds),
    [selectedIds, visibleIds]
  );
  const maxSelectableCount = Math.min(filteredTotal, MAX_BULK_SELECT_MATCHING);
  const allMatchingSelected =
    filteredTotal > 0 &&
    (filteredTotal <= visibleIds.length
      ? allVisibleSelected
      : allVisibleSelected && selectedIds.size >= maxSelectableCount);

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate =
        visibleSelectedCount > 0 && !allVisibleSelected;
    }
  }, [visibleSelectedCount, allVisibleSelected]);

  // Only aggregate contributor breakdown when the permanent delete confirmation dialog is open
  const selectedContributorBreakdown = useMemo(() => {
    if (!pendingPermanentDeleteIds || pendingPermanentDeleteIds.length === 0) return [];
    const targetSet = new Set(pendingPermanentDeleteIds);
    const counts = new Map<string, { label: string; count: number }>();
    for (const u of uploads) {
      if (!targetSet.has(u.id)) continue;
      const label =
        uploadDisplayById.get(u.id)?.uploaderName || `User ${u.uploaded_by.slice(0, 8)}`;
      const prev = counts.get(u.uploaded_by) ?? { label, count: 0 };
      prev.count += 1;
      counts.set(u.uploaded_by, prev);
    }
    if (counts.size === 0 && pendingPermanentDeleteIds.length > 0) {
      return [
        {
          label: 'Selected archives across pages',
          count: pendingPermanentDeleteIds.length,
        },
      ];
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [pendingPermanentDeleteIds, uploads, uploadDisplayById]);

  const handleSwitchViewScope = useCallback(
    (nextScope: UploadViewScope) => {
      if (!isAdmin) return;
      if ((nextScope === 'training' || nextScope === 'quality_check') && !canManageTraining) return;
      setOpenRowStatusMenu(null);
      if (tableContainerRef.current) {
        tableContainerRef.current.scrollTop = 0;
      }
      setScrollTop(0);
      setCurrentPage(0);
      setMatchingSelectionHint(null);
      setViewScope(nextScope);
      setSelectedIds(new Set());
    },
    [isAdmin, canManageTraining]
  );

  const handleToggleSelectCurrentPage = useCallback(() => {
    setMatchingSelectionHint(null);
    setSelectedIds((prev) => toggleSelectAllVisible(prev, visibleIds));
  }, [visibleIds]);

  const handleToggleSelectAllVisible = useCallback(async () => {
    if (filteredTotal <= 0 || isSelectingAllMatching) return;
    if (filteredTotal <= visibleIds.length) {
      setMatchingSelectionHint(null);
      setSelectedIds((prev) => toggleSelectAllVisible(prev, visibleIds));
      return;
    }

    if (allMatchingSelected) {
      setMatchingSelectionHint(null);
      setSelectedIds(new Set());
      return;
    }

    if (filteredTotal > MAX_BULK_SELECT_MATCHING) {
      setSelectedIds((prev) => toggleSelectAllVisible(prev, visibleIds));
      setMatchingSelectionHint(
        `Toggled this page (${visibleIds.length}). Select All across pages is capped at ${MAX_BULK_SELECT_MATCHING.toLocaleString()} — narrow filters first.`
      );
      return;
    }

    setIsSelectingAllMatching(true);
    setMatchingSelectionHint(null);
    setErrorMessage(null);
    try {
      const { data, error } = await supabase.rpc('list_corpus_upload_ids', {
        p_scope: effectiveViewScope,
        p_mine_only: !isAdmin || adminFilterMineOnly,
        p_include_all_non_trashed_in_active: !canManageTraining,
        p_contributor_id:
          canManageTraining && contributorFilter !== 'all' ? contributorFilter : null,
        p_status_filter: statusFilter,
        p_dataset_name: datasetFilter,
        p_search: deferredSearchQuery.trim(),
        p_matching_contributor_ids: matchingContributorIds,
        p_sort_order: sortOrder,
        p_limit: MAX_BULK_SELECT_MATCHING,
      });
      if (error) throw error;
      const allIds = ((data || []) as { id: string }[]).map((row) => row.id);
      setSelectedIds(new Set(allIds));
    } catch (err) {
      console.error('Select all matching error:', err);
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to select matching archives.'
      );
    } finally {
      setIsSelectingAllMatching(false);
    }
  }, [
    filteredTotal,
    isSelectingAllMatching,
    visibleIds,
    allMatchingSelected,
    effectiveViewScope,
    isAdmin,
    adminFilterMineOnly,
    canManageTraining,
    contributorFilter,
    statusFilter,
    datasetFilter,
    deferredSearchQuery,
    matchingContributorIds,
    sortOrder,
  ]);

  const handleToggleRowSelection = useCallback((id: string) => {
    setSelectedIds((prev) => toggleSingleSelection(prev, id));
  }, []);

  const handleClearSelection = useCallback(() => {
    setSelectedIds((prev) => clearSelection(prev));
  }, []);

  // Viewport windowing keeps DOM size constant (~20-25 rows) for 1,500-5,000+ archives
  const shouldVirtualize = filteredUploads.length > VIRTUALIZE_THRESHOLD;
  const rowHeight = measuredRowHeight > 30 ? measuredRowHeight : isAdmin ? 75 : 58;
  const visibleCapacity = Math.max(1, Math.ceil(viewportHeight / rowHeight));

  let windowStartIndex = 0;
  let windowEndIndex = filteredUploads.length;
  let topSpacerHeight = 0;
  let bottomSpacerHeight = 0;

  if (shouldVirtualize) {
    const rawStart = Math.max(0, Math.floor(scrollTop / rowHeight) - ROW_OVERSCAN);
    const maxStart = Math.max(0, filteredUploads.length - visibleCapacity - ROW_OVERSCAN);
    windowStartIndex = Math.min(rawStart, maxStart);
    windowEndIndex = Math.min(
      filteredUploads.length,
      Math.max(windowStartIndex + visibleCapacity + ROW_OVERSCAN * 2, visibleCapacity + ROW_OVERSCAN)
    );
    topSpacerHeight = windowStartIndex * rowHeight;
    bottomSpacerHeight = Math.max(0, (filteredUploads.length - windowEndIndex) * rowHeight);
  }

  const renderedUploads = useMemo(
    () =>
      shouldVirtualize
        ? filteredUploads.slice(windowStartIndex, windowEndIndex)
        : filteredUploads,
    [shouldVirtualize, filteredUploads, windowStartIndex, windowEndIndex]
  );

  useEffect(() => {
    const firstRow = measureRowRef.current;
    if (!firstRow) return;
    const h = Math.round(firstRow.getBoundingClientRect().height);
    if (h > 30 && Math.abs(h - measuredRowHeight) >= 2) {
      setMeasuredRowHeight(h);
    }
  }, [isAdmin, adminFilterMineOnly, renderedUploads.length, measuredRowHeight]);

  const handleCancelBulkDelete = () => {
    if (!deleteProgress || isCancellingDelete) return;
    setIsCancellingDelete(true);
    deleteAbortRef.current?.abort();
  };

  const runTrashOrRestoreIds = useCallback(
    async (targetIds: string[], isTrashed: boolean) => {
      if (!isAdmin || targetIds.length === 0 || deleteProgress) return;

      const controller = new AbortController();
      deleteAbortRef.current = controller;
      setBulkActionMode(isTrashed ? 'trash' : 'restore');
      setIsCancellingDelete(false);
      setErrorMessage(null);
      setDeleteSuccessMessage(null);
      setDeleteProgress({
        processed: 0,
        total: targetIds.length,
        deletedCount: 0,
        failedCount: 0,
        storageDeletedCount: 0,
        dbDeletedCount: 0,
      });

      try {
        if (!supabaseUrl) {
          throw new Error('Supabase URL is not configured.');
        }
        const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
        const accessToken = sessionData?.session?.access_token;
        if (sessionErr || !accessToken) {
          throw new Error('Your session has expired. Please sign in again.');
        }

        const actionName = isTrashed ? 'trash' : 'restore';
        const nowIso = new Date().toISOString();
        let remainingStorageAlignment = 0;
        const summary = await runChunkedTrashAction(
          targetIds,
          async (chunk) => {
            const res = await fetch(`${supabaseUrl}/functions/v1/corpus-upload?action=${actionName}`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ uploadIds: chunk }),
            });
            const payload = (await res.json().catch(() => ({}))) as Partial<TrashBatchApiResponse> & {
              error?: string;
              storageAlignment?: { remaining_non_canonical?: number; done?: boolean };
            };
            if (!res.ok) {
              throw new Error(payload.error || `Request failed with HTTP ${res.status}`);
            }
            if (payload.storageAlignment) {
              remainingStorageAlignment = Number(
                payload.storageAlignment.remaining_non_canonical || 0
              );
            }
            return {
              ok: Boolean(payload.ok),
              isTrashed,
              updatedIds: Array.isArray(payload.updatedIds) ? payload.updatedIds : [],
              failedIds: Array.isArray(payload.failedIds) ? payload.failedIds : [],
              updatedCount: Number(payload.updatedCount || 0),
              indexBatchesUpdatedCount: Number(payload.indexBatchesUpdatedCount || 0),
              errors: Array.isArray(payload.errors) ? payload.errors : [],
            };
          },
          {
            isTrashed,
            chunkSize: DELETE_BATCH_SIZE,
            signal: controller.signal,
            onChunkComplete: (chunkUpdatedIds, progress) => {
              setDeleteProgress(progress);
              if (chunkUpdatedIds.length > 0) {
                const updatedSet = new Set(chunkUpdatedIds.map((id) => id.toLowerCase()));
                setUploads((prev) =>
                  prev.map((u) =>
                    updatedSet.has(u.id.toLowerCase())
                      ? {
                          ...u,
                          is_trashed: isTrashed,
                          trashed_at: isTrashed ? nowIso : null,
                          trashed_by: isTrashed ? user?.id ?? null : null,
                        }
                      : u
                  )
                );
                setSelectedIds((prev) => {
                  if (prev.size === 0) return prev;
                  let next: Set<string> | null = null;
                  for (const id of prev) {
                    if (updatedSet.has(id.toLowerCase())) {
                      if (!next) next = new Set(prev);
                      next.delete(id);
                    }
                  }
                  return next ?? prev;
                });
              }
            },
          }
        );

        const count = summary.updatedIds.length;
        if (summary.cancelled) {
          setDeleteSuccessMessage(
            count > 0
              ? `Cancelled after ${isTrashed ? 'moving' : 'restoring'} ${count} archive${count === 1 ? '' : 's'} ${isTrashed ? 'to Trash' : 'back to Active Corpus'}.`
              : `${isTrashed ? 'Move to Trash' : 'Restore'} cancelled.`
          );
        } else if (count > 0) {
          setDeleteSuccessMessage(
            isTrashed
              ? `Moved ${count} archive${count === 1 ? '' : 's'} to Trash. Storage .zip files remain preserved for review or restore.`
              : `Restored ${count} archive${count === 1 ? '' : 's'} back to Active Corpus.`
          );
        }
        if (summary.failedIds.length > 0) {
          const previewErrors = summary.errors
            .slice(0, 3)
            .map((e) => `${e.id.slice(0, 8)}: ${e.reason}`)
            .join('; ');
          setErrorMessage(
            `Failed to ${isTrashed ? 'move to Trash' : 'restore'} ${summary.failedIds.length} item${summary.failedIds.length === 1 ? '' : 's'}${previewErrors ? ` (${previewErrors})` : ''}.`
          );
        }

        await fetchUploads();
        if (remainingStorageAlignment > 0 && !controller.signal.aborted) {
          void drainRemainingSerialStorageAlignment(accessToken).then(() => fetchUploads());
        }
      } catch (err) {
        console.error('Trash/Restore error:', err);
        setErrorMessage(
          err instanceof Error
            ? err.message
            : `Failed to ${isTrashed ? 'move to Trash' : 'restore'} archives.`
        );
      } finally {
        if (deleteAbortRef.current === controller) {
          deleteAbortRef.current = null;
        }
        setDeleteProgress(null);
        setBulkActionMode(null);
        setIsCancellingDelete(false);
      }
    },
    [isAdmin, deleteProgress, fetchUploads, user]
  );

  const runTrainingStatusIds = useCallback(
    async (targetIds: string[], trainingStatus: TrainingStatus) => {
      if (!canManageTraining || targetIds.length === 0 || deleteProgress) return;

      const controller = new AbortController();
      deleteAbortRef.current = controller;
      const mode =
        trainingStatus === 'in_training'
          ? 'to_training'
          : trainingStatus === 'completed'
            ? 'mark_completed'
            : 'return_to_active';
      setBulkActionMode(mode);
      setIsCancellingDelete(false);
      setErrorMessage(null);
      setDeleteSuccessMessage(null);
      setDeleteProgress({
        processed: 0,
        total: targetIds.length,
        deletedCount: 0,
        failedCount: 0,
        storageDeletedCount: 0,
        dbDeletedCount: 0,
      });

      try {
        if (!supabaseUrl) {
          throw new Error('Supabase URL is not configured.');
        }
        const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
        const accessToken = sessionData?.session?.access_token;
        if (sessionErr || !accessToken) {
          throw new Error('Your session has expired. Please sign in again.');
        }

        const nowIso = new Date().toISOString();
        const mappedStatus: UploadStatus =
          trainingStatus === 'in_training'
            ? 'processing'
            : trainingStatus === 'completed'
              ? 'completed'
              : 'queued';

        const summary = await runChunkedTrainingAction(
          targetIds,
          async (chunk) => {
            const res = await fetch(`${supabaseUrl}/functions/v1/corpus-upload?action=training_status`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ uploadIds: chunk, trainingStatus }),
            });
            const payload = (await res.json().catch(() => ({}))) as Partial<TrainingStatusBatchApiResponse> & {
              error?: string;
            };
            if (!res.ok) {
              throw new Error(payload.error || `Request failed with HTTP ${res.status}`);
            }
            return {
              ok: Boolean(payload.ok),
              trainingStatus,
              updatedIds: Array.isArray(payload.updatedIds) ? payload.updatedIds : [],
              failedIds: Array.isArray(payload.failedIds) ? payload.failedIds : [],
              updatedCount: Number(payload.updatedCount || 0),
              errors: Array.isArray(payload.errors) ? payload.errors : [],
            };
          },
          {
            trainingStatus,
            chunkSize: DELETE_BATCH_SIZE,
            signal: controller.signal,
            onChunkComplete: (chunkUpdatedIds, progress) => {
              setDeleteProgress(progress);
              if (chunkUpdatedIds.length > 0) {
                const updatedSet = new Set(chunkUpdatedIds.map((id) => id.toLowerCase()));
                setUploads((prev) =>
                  prev.map((u) =>
                    updatedSet.has(u.id.toLowerCase())
                      ? {
                          ...u,
                          training_status: trainingStatus,
                          in_quality_queue:
                            trainingStatus === 'in_training' ? false : u.in_quality_queue,
                          quality_status:
                            trainingStatus === 'in_training' &&
                            u.in_quality_queue &&
                            u.quality_status === 'in_quality_check'
                              ? 'quality_passed'
                              : u.quality_status,
                          quality_checked_at:
                            trainingStatus === 'in_training' &&
                            u.in_quality_queue &&
                            u.quality_status === 'in_quality_check'
                              ? u.quality_checked_at || nowIso
                              : u.quality_checked_at,
                          training_queued_at:
                            trainingStatus === 'in_training'
                              ? u.training_queued_at || nowIso
                              : trainingStatus === 'none'
                                ? null
                                : u.training_queued_at,
                          status: mappedStatus,
                          completed_at:
                            trainingStatus === 'completed'
                              ? u.completed_at || nowIso
                              : trainingStatus === 'none'
                                ? null
                                : u.completed_at,
                        }
                      : u
                  )
                );
                setSelectedIds((prev) => {
                  if (prev.size === 0) return prev;
                  let next: Set<string> | null = null;
                  for (const id of prev) {
                    if (updatedSet.has(id.toLowerCase())) {
                      if (!next) next = new Set(prev);
                      next.delete(id);
                    }
                  }
                  return next ?? prev;
                });
              }
            },
          }
        );

        const count = summary.updatedIds.length;
        const actionVerb =
          trainingStatus === 'in_training'
            ? 'sent to Training'
            : trainingStatus === 'completed'
              ? 'marked Completed'
              : 'returned to Active';

        if (summary.cancelled) {
          setDeleteSuccessMessage(
            count > 0
              ? `Cancelled after ${count} archive${count === 1 ? '' : 's'} ${actionVerb}.`
              : 'Training queue update cancelled.'
          );
        } else if (count > 0) {
          setDeleteSuccessMessage(
            trainingStatus === 'in_training'
              ? `Sent ${count} archive${count === 1 ? '' : 's'} to the Training queue.`
              : trainingStatus === 'completed'
                ? `Marked ${count} archive${count === 1 ? '' : 's'} as Completed.`
                : `Returned ${count} archive${count === 1 ? '' : 's'} back to Active Corpus.`
          );
        }

        if (summary.failedIds.length > 0) {
          const previewErrors = summary.errors
            .slice(0, 3)
            .map((e) => `${e.id.slice(0, 8)}: ${e.reason}`)
            .join('; ');
          setErrorMessage(
            `Skipped or failed ${summary.failedIds.length} item${summary.failedIds.length === 1 ? '' : 's'}${previewErrors ? ` (${previewErrors})` : ''}.`
          );
        }

        await fetchUploads();
      } catch (err) {
        console.error('Training queue update error:', err);
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to update Training queue status.'
        );
      } finally {
        if (deleteAbortRef.current === controller) {
          deleteAbortRef.current = null;
        }
        setDeleteProgress(null);
        setBulkActionMode(null);
        setIsCancellingDelete(false);
      }
    },
    [canManageTraining, deleteProgress, fetchUploads]
  );

  const runQualityStatusIds = useCallback(
    async (
      targetIds: string[],
      options: {
        inQualityQueue: boolean | null;
        qualityStatus: QualityStatus | null;
        action?:
          | 'send_to_quality_check'
          | 'mark_quality_passed'
          | 'mark_needs_fix'
          | 'move_to_active'
          | 'quality_status';
      }
    ) => {
      if (!canManageTraining || targetIds.length === 0 || deleteProgress) return;

      const controller = new AbortController();
      deleteAbortRef.current = controller;
      const mode =
        options.inQualityQueue === true
          ? 'to_quality_check'
          : options.inQualityQueue === false
            ? 'move_qc_to_active'
            : options.qualityStatus === 'quality_passed'
              ? 'mark_quality_passed'
              : 'mark_needs_fix';
      setBulkActionMode(mode);
      setIsCancellingDelete(false);
      setErrorMessage(null);
      setDeleteSuccessMessage(null);
      setDeleteProgress({
        processed: 0,
        total: targetIds.length,
        deletedCount: 0,
        failedCount: 0,
        storageDeletedCount: 0,
        dbDeletedCount: 0,
      });

      try {
        if (!supabaseUrl) {
          throw new Error('Supabase URL is not configured.');
        }
        const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
        const accessToken = sessionData?.session?.access_token;
        if (sessionErr || !accessToken) {
          throw new Error('Your session has expired. Please sign in again.');
        }

        const nowIso = new Date().toISOString();
        const endpointAction = options.action || 'quality_status';
        const summary = await runChunkedQualityAction(
          targetIds,
          async (chunk) => {
            const res = await fetch(
              `${supabaseUrl}/functions/v1/corpus-upload?action=${endpointAction}`,
              {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  uploadIds: chunk,
                  ...(options.inQualityQueue !== null
                    ? { inQualityQueue: options.inQualityQueue }
                    : {}),
                  ...(options.qualityStatus ? { qualityStatus: options.qualityStatus } : {}),
                }),
              }
            );
            const payload = (await res.json().catch(() => ({}))) as Partial<
              QualityStatusBatchApiResponse
            > & {
              error?: string;
            };
            if (!res.ok) {
              throw new Error(payload.error || `Request failed with HTTP ${res.status}`);
            }
            return {
              ok: Boolean(payload.ok),
              inQualityQueue: options.inQualityQueue,
              qualityStatus: options.qualityStatus,
              updatedIds: Array.isArray(payload.updatedIds) ? payload.updatedIds : [],
              failedIds: Array.isArray(payload.failedIds) ? payload.failedIds : [],
              updatedCount: Number(payload.updatedCount || 0),
              errors: Array.isArray(payload.errors) ? payload.errors : [],
            };
          },
          {
            inQualityQueue: options.inQualityQueue,
            qualityStatus: options.qualityStatus,
            chunkSize: DELETE_BATCH_SIZE,
            signal: controller.signal,
            onChunkComplete: (chunkUpdatedIds, progress) => {
              setDeleteProgress(progress);
              if (chunkUpdatedIds.length > 0) {
                const updatedSet = new Set(chunkUpdatedIds.map((id) => id.toLowerCase()));
                setUploads((prev) =>
                  prev.map((u) => {
                    if (!updatedSet.has(u.id.toLowerCase())) return u;
                    const nextInQueue =
                      options.inQualityQueue !== null
                        ? options.inQualityQueue
                        : Boolean(u.in_quality_queue);
                    const nextQStatus: QualityStatus =
                      options.qualityStatus ??
                      (nextInQueue
                        ? 'in_quality_check'
                        : u.quality_status === 'in_quality_check'
                          ? 'unchecked'
                          : u.quality_status ?? 'unchecked');
                    return {
                      ...u,
                      in_quality_queue: nextInQueue,
                      quality_status: nextQStatus,
                      quality_queued_at: nextInQueue ? u.quality_queued_at || nowIso : u.quality_queued_at,
                      quality_checked_at:
                        nextQStatus === 'quality_passed' || nextQStatus === 'needs_fix'
                          ? nowIso
                          : u.quality_checked_at,
                      training_status:
                        nextInQueue && u.training_status === 'in_training' ? 'none' : u.training_status,
                      status:
                        nextInQueue && u.training_status === 'in_training' && u.status === 'processing'
                          ? 'queued'
                          : u.status,
                    };
                  })
                );
                if (options.inQualityQueue !== null) {
                  setSelectedIds((prev) => {
                    if (prev.size === 0) return prev;
                    let next: Set<string> | null = null;
                    for (const id of prev) {
                      if (updatedSet.has(id.toLowerCase())) {
                        if (!next) next = new Set(prev);
                        next.delete(id);
                      }
                    }
                    return next ?? prev;
                  });
                }
              }
            },
          }
        );

        const count = summary.updatedIds.length;
        if (summary.cancelled) {
          setDeleteSuccessMessage(
            count > 0
              ? `Cancelled Quality Check update after ${count} archive${count === 1 ? '' : 's'}.`
              : 'Quality Check update cancelled.'
          );
        } else if (count > 0) {
          setDeleteSuccessMessage(
            options.inQualityQueue === true
              ? `Sent ${count} archive${count === 1 ? '' : 's'} to Quality Check.`
              : options.inQualityQueue === false
                ? `Moved ${count} archive${count === 1 ? '' : 's'} back to Active Corpus.`
                : options.qualityStatus === 'quality_passed'
                  ? `Marked ${count} archive${count === 1 ? '' : 's'} as Quality Passed.`
                  : `Updated Quality Check status for ${count} archive${count === 1 ? '' : 's'}.`
          );
        }

        if (summary.failedIds.length > 0) {
          const previewErrors = summary.errors
            .slice(0, 3)
            .map((e) => `${e.id.slice(0, 8)}: ${e.reason}`)
            .join('; ');
          setErrorMessage(
            `Skipped or failed ${summary.failedIds.length} item${summary.failedIds.length === 1 ? '' : 's'}${previewErrors ? ` (${previewErrors})` : ''}.`
          );
        }

        await fetchUploads();
      } catch (err) {
        console.error('Quality Check update error:', err);
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to update Quality Check status.'
        );
      } finally {
        if (deleteAbortRef.current === controller) {
          deleteAbortRef.current = null;
        }
        setDeleteProgress(null);
        setBulkActionMode(null);
        setIsCancellingDelete(false);
      }
    },
    [canManageTraining, deleteProgress, fetchUploads]
  );

  const handleSendSingleToQualityCheck = useCallback(
    (id: string) => {
      void runQualityStatusIds([id], {
        inQualityQueue: true,
        qualityStatus: 'in_quality_check',
        action: 'send_to_quality_check',
      });
    },
    [runQualityStatusIds]
  );

  const handleMarkSingleQualityPassed = useCallback(
    (id: string) => {
      void runQualityStatusIds([id], {
        inQualityQueue: null,
        qualityStatus: 'quality_passed',
        action: 'mark_quality_passed',
      });
    },
    [runQualityStatusIds]
  );

  const handleMoveSingleQcToActive = useCallback(
    (id: string) => {
      void runQualityStatusIds([id], {
        inQualityQueue: false,
        qualityStatus: null,
        action: 'move_to_active',
      });
    },
    [runQualityStatusIds]
  );

  const handleSendSingleToTraining = useCallback(
    (id: string) => {
      void runTrainingStatusIds([id], 'in_training');
    },
    [runTrainingStatusIds]
  );

  const handleMarkSingleCompleted = useCallback(
    (id: string) => {
      void runTrainingStatusIds([id], 'completed');
    },
    [runTrainingStatusIds]
  );

  const handleReturnSingleToActive = useCallback(
    (id: string) => {
      void runTrainingStatusIds([id], 'none');
    },
    [runTrainingStatusIds]
  );

  const fetchAuditReference = useCallback(async () => {
    if (!canManageTraining || !supabaseUrl) return;
    setLoadingAuditRef(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) return;
      const res = await fetch(`${supabaseUrl}/functions/v1/corpus-upload?action=audit_reference`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) return;
      const payload = (await res.json()) as { reference?: AuditReferenceArchive | null };
      setAuditReference(payload.reference ?? null);
    } catch {
      // Non-fatal UI fetch failure
    } finally {
      setLoadingAuditRef(false);
    }
  }, [canManageTraining]);

  const fetchAgentKeysForAdmin = useCallback(async () => {
    if (!canManageTraining || !supabaseUrl) return;
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) return;
      const res = await fetch(`${supabaseUrl}/functions/v1/corpus-upload?action=cli_keys`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) return;
      const payload = (await res.json()) as { keys?: CliApiKey[] };
      const activeKeys = (Array.isArray(payload.keys) ? payload.keys : []).filter((k) => k.is_active);
      setAgentKeys(activeKeys);
      setSelectedAgentKeyId((prev) => {
        if (prev && activeKeys.some((k) => k.id === prev)) return prev;
        const preferred =
          activeKeys.find((k) => k.is_owner && k.can_copy) ||
          activeKeys.find((k) => k.is_owner) ||
          activeKeys[0];
        return preferred?.id || '';
      });
    } catch {
      // Non-fatal UI fetch failure
    }
  }, [canManageTraining]);

  useEffect(() => {
    if (!canManageTraining) return;
    if (effectiveViewScope === 'quality_check') {
      void fetchAuditReference();
      void fetchAgentKeysForAdmin();
    } else if (effectiveViewScope === 'training' || showTrainingGuideModal) {
      void fetchAgentKeysForAdmin();
    }
  }, [
    canManageTraining,
    effectiveViewScope,
    showTrainingGuideModal,
    fetchAuditReference,
    fetchAgentKeysForAdmin,
  ]);

  const handleUploadAuditReference = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !canManageTraining || !supabaseUrl) return;

    if (!file.name.toLowerCase().endsWith('.zip')) {
      setErrorMessage('Reference corpus upload must be a .zip file.');
      return;
    }

    setUploadingAuditRef(true);
    setErrorMessage(null);
    setDeleteSuccessMessage(null);
    try {
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (sessionErr || !accessToken) {
        throw new Error('Your session has expired. Please sign in again.');
      }

      const res = await fetch(`${supabaseUrl}/functions/v1/corpus-upload?action=audit_reference`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/zip',
          'X-Original-Filename': file.name,
        },
        body: file,
      });
      const payload = (await res.json().catch(() => ({}))) as {
        reference?: AuditReferenceArchive | null;
        error?: string;
      };
      if (!res.ok || !payload.reference) {
        throw new Error(payload.error || `Failed to upload reference ZIP (HTTP ${res.status}).`);
      }
      setAuditReference(payload.reference);
      setDeleteSuccessMessage(
        `Uploaded isolated audit reference "${payload.reference.original_filename}". It is stored separately and excluded from Active & contributor archives.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to upload reference ZIP.');
    } finally {
      setUploadingAuditRef(false);
    }
  };

  const handleRemoveAuditReference = async () => {
    if (!canManageTraining || !supabaseUrl || deletingAuditRef) return;
    setDeletingAuditRef(true);
    setErrorMessage(null);
    try {
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (sessionErr || !accessToken) {
        throw new Error('Your session has expired. Please sign in again.');
      }
      const res = await fetch(
        `${supabaseUrl}/functions/v1/corpus-upload?action=audit_reference_delete`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error || `Failed to remove reference ZIP (HTTP ${res.status}).`);
      }
      setAuditReference(null);
      setDeleteSuccessMessage('Removed Audit Reference ZIP from isolated audit storage.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to remove reference ZIP.');
    } finally {
      setDeletingAuditRef(false);
    }
  };

  const handleGenerateAgentKeyForPanel = async (label = 'Audit & Training Agent Key') => {
    if (!canManageTraining || !supabaseUrl || generatingAgentKey) return null;
    setGeneratingAgentKey(true);
    setErrorMessage(null);
    try {
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (sessionErr || !accessToken) {
        throw new Error('Your session has expired. Please sign in again.');
      }
      const res = await fetch(`${supabaseUrl}/functions/v1/corpus-upload?action=cli_keys_create`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: label }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        key?: CliApiKey;
        token?: string;
        error?: string;
      };
      if (!res.ok || !payload.token || !payload.key) {
        throw new Error(payload.error || `Failed to generate agent key (HTTP ${res.status}).`);
      }
      setGeneratedAgentToken({ keyId: payload.key.id, token: payload.token });
      setSelectedAgentKeyId(payload.key.id);
      await fetchAgentKeysForAdmin();
      return payload.token;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to generate agent key.');
      return null;
    } finally {
      setGeneratingAgentKey(false);
    }
  };

  const resolveCopyableAgentToken = async (): Promise<string | null> => {
    if (!canManageTraining || !supabaseUrl) return null;
    const selected = agentKeys.find((k) => k.id === selectedAgentKeyId);
    if (selected && generatedAgentToken?.keyId === selected.id) {
      return generatedAgentToken.token;
    }
    if (!selected || !selected.can_copy || !selected.is_owner) {
      return null;
    }
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    if (!accessToken) return null;
    const res = await fetch(`${supabaseUrl}/functions/v1/corpus-upload?action=cli_keys_copy`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ keyId: selected.id }),
    });
    if (!res.ok) return null;
    const payload = (await res.json().catch(() => ({}))) as { token?: string };
    if (payload.token) {
      setGeneratedAgentToken({ keyId: selected.id, token: payload.token });
      return payload.token;
    }
    return null;
  };

  const markCopiedAgentTarget = (target: string) => {
    setCopiedAgentTarget(target);
    setTimeout(() => {
      setCopiedAgentTarget((curr) => (curr === target ? null : curr));
    }, 2000);
  };

  const handleCopyAgentKey = async () => {
    if (copyingAgentKey) return;
    setCopyingAgentKey(true);
    try {
      const token = await resolveCopyableAgentToken();
      if (!token) {
        setErrorMessage(
          'Select a copyable key you own or click Generate Agent Key to create one.'
        );
        return;
      }
      await navigator.clipboard.writeText(token);
      markCopiedAgentTarget('agent_key');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to copy agent key.');
    } finally {
      setCopyingAgentKey(false);
    }
  };

  const selectedAgentKeyObj = useMemo(
    () => agentKeys.find((k) => k.id === selectedAgentKeyId) ?? null,
    [agentKeys, selectedAgentKeyId]
  );

  const resolvedApiBaseUrl = useMemo(
    () => `${(supabaseUrl || 'https://your-project-id.supabase.co').replace(/\/+$/, '')}/functions/v1/corpus-api`,
    []
  );

  const previewAgentPromptText = useMemo(
    () =>
      buildAuditAgentPrompt({
        apiBaseUrl: resolvedApiBaseUrl,
        cliKey:
          generatedAgentToken && generatedAgentToken.keyId === selectedAgentKeyId
            ? generatedAgentToken.token
            : selectedAgentKeyObj
              ? `${selectedAgentKeyObj.key_prefix}...`
              : null,
        referenceFilename: auditReference?.original_filename ?? null,
        referenceSha256: auditReference?.sha256 ?? null,
        auditCount: qualityCheckCount,
        contributorLabel: selectedContributor?.full_name || selectedContributor?.email || null,
      }),
    [
      resolvedApiBaseUrl,
      generatedAgentToken,
      selectedAgentKeyId,
      selectedAgentKeyObj,
      auditReference,
      qualityCheckCount,
      selectedContributor,
    ]
  );

  const handleCopyAgentPrompt = async () => {
    setCopyingAgentKey(true);
    try {
      const token = await resolveCopyableAgentToken();
      const promptText = buildAuditAgentPrompt({
        apiBaseUrl: resolvedApiBaseUrl,
        cliKey: token || null,
        referenceFilename: auditReference?.original_filename ?? null,
        referenceSha256: auditReference?.sha256 ?? null,
        auditCount: qualityCheckCount,
        contributorLabel: selectedContributor?.full_name || selectedContributor?.email || null,
      });
      await navigator.clipboard.writeText(promptText);
      markCopiedAgentTarget('agent_prompt');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to copy Agent prompt.');
    } finally {
      setCopyingAgentKey(false);
    }
  };

  const trainingSnippets = useMemo(
    () =>
      buildTrainingGuideSnippets({
        apiBaseUrl: resolvedApiBaseUrl,
        cliKey:
          generatedAgentToken && generatedAgentToken.keyId === selectedAgentKeyId
            ? generatedAgentToken.token
            : null,
      }),
    [resolvedApiBaseUrl, generatedAgentToken, selectedAgentKeyId]
  );

  const handleCopyTrainingSnippet = async (target: 'notebook' | 'cli' | 'curl') => {
    setCopyingAgentKey(true);
    try {
      const token = await resolveCopyableAgentToken();
      const snippets = buildTrainingGuideSnippets({
        apiBaseUrl: resolvedApiBaseUrl,
        cliKey: token || null,
      });
      const text =
        target === 'notebook'
          ? snippets.notebookPython
          : target === 'cli'
            ? snippets.cliWorkflow
            : snippets.curlCheckAndComplete;
      await navigator.clipboard.writeText(text);
      markCopiedAgentTarget(`training_${target}`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to copy Training snippet.');
    } finally {
      setCopyingAgentKey(false);
    }
  };

  const handleMoveSingleToTrash = useCallback(
    (id: string) => {
      void runTrashOrRestoreIds([id], true);
    },
    [runTrashOrRestoreIds]
  );

  const handleRestoreSingle = useCallback(
    (id: string) => {
      void runTrashOrRestoreIds([id], false);
    },
    [runTrashOrRestoreIds]
  );

  const handleDeleteForeverSingle = useCallback(
    (id: string) => {
      if (!isAdmin) return;
      setPendingPermanentDeleteIds([id]);
    },
    [isAdmin]
  );

  const handleConfirmBulkDelete = async () => {
    if (!isAdmin) return;
    const targetIds = pendingPermanentDeleteIds ?? Array.from(selectedIds);
    if (targetIds.length === 0 || deleteProgress) return;

    const controller = new AbortController();
    deleteAbortRef.current = controller;
    setPendingPermanentDeleteIds(null);
    setBulkActionMode('delete');
    setIsCancellingDelete(false);
    setErrorMessage(null);
    setDeleteSuccessMessage(null);
    setDeleteProgress({
      processed: 0,
      total: targetIds.length,
      deletedCount: 0,
      failedCount: 0,
      storageDeletedCount: 0,
      dbDeletedCount: 0,
    });

    try {
      if (!supabaseUrl) {
        throw new Error('Supabase URL is not configured.');
      }
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (sessionErr || !accessToken) {
        throw new Error('Your session has expired. Please sign in again.');
      }

      let remainingStorageAlignment = 0;
      const summary = await runChunkedDelete(
        targetIds,
        async (chunk) => {
          const res = await fetch(`${supabaseUrl}/functions/v1/corpus-upload?action=delete`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ uploadIds: chunk }),
          });
          const payload = (await res.json().catch(() => ({}))) as Partial<DeleteBatchApiResponse> & {
            error?: string;
            storageAlignment?: { remaining_non_canonical?: number; done?: boolean };
          };
          if (!res.ok) {
            throw new Error(payload.error || `Delete request failed with HTTP ${res.status}`);
          }
          if (payload.storageAlignment) {
            remainingStorageAlignment = Number(
              payload.storageAlignment.remaining_non_canonical || 0
            );
          }
          return {
            ok: Boolean(payload.ok),
            deletedIds: Array.isArray(payload.deletedIds) ? payload.deletedIds : [],
            failedIds: Array.isArray(payload.failedIds) ? payload.failedIds : [],
            storageDeletedCount: Number(payload.storageDeletedCount || 0),
            dbDeletedCount: Number(payload.dbDeletedCount || 0),
            indexBatchesDeletedCount: Number(payload.indexBatchesDeletedCount || 0),
            errors: Array.isArray(payload.errors) ? payload.errors : [],
          };
        },
        {
          chunkSize: DELETE_BATCH_SIZE,
          signal: controller.signal,
          onChunkComplete: (chunkDeletedIds, progress) => {
            setDeleteProgress(progress);
            if (chunkDeletedIds.length > 0) {
              const removedSet = new Set(chunkDeletedIds.map((id) => id.toLowerCase()));
              setUploads((prev) => prev.filter((u) => !removedSet.has(u.id.toLowerCase())));
              setSelectedIds((prev) => {
                if (prev.size === 0) return prev;
                let next: Set<string> | null = null;
                for (const id of prev) {
                  if (removedSet.has(id.toLowerCase())) {
                    if (!next) next = new Set(prev);
                    next.delete(id);
                  }
                }
                return next ?? prev;
              });
            }
          },
        }
      );

      if (summary.cancelled) {
        setDeleteSuccessMessage(
          summary.deletedIds.length > 0
            ? `Cancelled permanent deletion after removing ${summary.deletedIds.length} archive${summary.deletedIds.length === 1 ? '' : 's'} (${summary.storageDeletedCount} storage object${summary.storageDeletedCount === 1 ? '' : 's'}, ${summary.dbDeletedCount} database row${summary.dbDeletedCount === 1 ? '' : 's'}).`
            : 'Permanent deletion cancelled.'
        );
      } else if (summary.deletedIds.length > 0) {
        setDeleteSuccessMessage(
          `Permanently deleted ${summary.deletedIds.length} archive${summary.deletedIds.length === 1 ? '' : 's'} (${summary.storageDeletedCount} storage object${summary.storageDeletedCount === 1 ? '' : 's'}, ${summary.dbDeletedCount} database row${summary.dbDeletedCount === 1 ? '' : 's'}).`
        );
      }
      if (summary.failedIds.length > 0) {
        const previewErrors = summary.errors
          .slice(0, 3)
          .map((e) => `${e.id.slice(0, 8)}: ${e.reason}`)
          .join('; ');
        setErrorMessage(
          `Failed to delete ${summary.failedIds.length} item${summary.failedIds.length === 1 ? '' : 's'}${previewErrors ? ` (${previewErrors})` : ''}.`
        );
      }

      await fetchUploads();
      if (remainingStorageAlignment > 0 && !controller.signal.aborted) {
        void drainRemainingSerialStorageAlignment(accessToken).then(() => fetchUploads());
      }
    } catch (err) {
      console.error('Bulk delete error:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Bulk delete failed.');
    } finally {
      if (deleteAbortRef.current === controller) {
        deleteAbortRef.current = null;
      }
      setDeleteProgress(null);
      setBulkActionMode(null);
      setIsCancellingDelete(false);
    }
  };

  return (
    <div className="w-full bg-white border border-zinc-200 rounded-xl p-5 sm:p-6 shadow-sm">
      {/* Top Header & Dedicated Filter Toolbar */}
      <div className="mb-5 pb-4 border-b border-zinc-200 space-y-4">
        {/* Row 1: Title + Primary Page Actions */}
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-black tracking-tight sm:whitespace-nowrap">
                {effectiveViewScope === 'trash'
                  ? 'Trash — Trashed Corpus Archives'
                  : canManageTraining && effectiveViewScope === 'quality_check'
                    ? 'Quality Check — Audit & Fix Queue'
                    : canManageTraining && effectiveViewScope === 'training'
                      ? 'Training Queue — Ready for Model Training'
                      : canManageTraining
                        ? 'Corpus Archives — Admin Oversight'
                        : 'My Upload History'}
              </h2>
              <span className="text-[10px] px-2 py-0.5 rounded font-mono font-bold tabular-nums bg-zinc-100 text-zinc-800 border border-zinc-200 shrink-0 whitespace-nowrap">
                {filteredTotal.toLocaleString()} {filteredTotal === 1 ? 'archive' : 'archives'}
              </span>
            </div>
            {(() => {
              const headerSubtitle =
                effectiveViewScope === 'trash'
                  ? 'Archives in Trash are excluded from active training & CLI sync. Download any .zip to inspect, Restore, or Delete Permanently.'
                  : canManageTraining && effectiveViewScope === 'quality_check'
                    ? 'Archives staged for quality inspection, comparison, and fixes via UI or Quality Check API. Send audited archives directly to Training or Move to Active.'
                    : canManageTraining && effectiveViewScope === 'training'
                      ? 'Curated corpus archives explicitly queued for model training. CLI & Training API sync pulls exclusively from this queue.'
                      : canManageTraining
                        ? null
                        : 'All archives you uploaded to Supabase Storage with cryptographic batch IDs.';

              return headerSubtitle ? (
                <p className="text-xs text-zinc-600 mt-1 min-h-[18px]">{headerSubtitle}</p>
              ) : null;
            })()}
          </div>

          {/* Primary Actions: Refresh, Admin Scope Tabs, Download All */}
          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={loading || isRefreshing}
              className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-zinc-300 hover:border-zinc-500 bg-white text-zinc-700 hover:text-black transition-colors disabled:opacity-50 shrink-0"
              title={isRefreshing ? 'Syncing latest archives...' : 'Refresh uploads'}
              aria-label="Refresh uploads"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading || isRefreshing ? 'animate-spin text-black' : ''}`}
              />
            </button>

            {isAdmin && (
              <div
                role="tablist"
                aria-label="Corpus archive views"
                className="inline-flex items-center h-8 p-0.5 rounded-lg bg-zinc-100 border border-zinc-200 shrink-0"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveViewScope === 'active'}
                  onClick={() => handleSwitchViewScope('active')}
                  className={`inline-flex items-center h-full px-3 rounded-md text-[11px] font-semibold tabular-nums whitespace-nowrap transition-colors ${
                    effectiveViewScope === 'active'
                      ? 'bg-black text-white shadow-xs'
                      : 'text-zinc-600 hover:text-black'
                  }`}
                >
                  Active ({activeCount})
                </button>
                {canManageTraining && (
                  <>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={effectiveViewScope === 'quality_check'}
                      onClick={() => handleSwitchViewScope('quality_check')}
                      className={`inline-flex items-center space-x-1.5 h-full px-3 rounded-md text-[11px] font-semibold tabular-nums whitespace-nowrap transition-colors ${
                        effectiveViewScope === 'quality_check'
                          ? 'bg-black text-white shadow-xs'
                          : 'text-zinc-600 hover:text-black'
                      }`}
                    >
                      <ShieldCheck className="w-3 h-3" />
                      <span>Quality Check ({qualityCheckCount})</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={effectiveViewScope === 'training'}
                      onClick={() => handleSwitchViewScope('training')}
                      className={`inline-flex items-center space-x-1.5 h-full px-3 rounded-md text-[11px] font-semibold tabular-nums whitespace-nowrap transition-colors ${
                        effectiveViewScope === 'training'
                          ? 'bg-black text-white shadow-xs'
                          : 'text-zinc-600 hover:text-black'
                      }`}
                    >
                      <Layers className="w-3 h-3" />
                      <span>Training ({trainingCount})</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveViewScope === 'trash'}
                  onClick={() => handleSwitchViewScope('trash')}
                  className={`inline-flex items-center space-x-1.5 h-full px-3 rounded-md text-[11px] font-semibold tabular-nums whitespace-nowrap transition-colors ${
                    effectiveViewScope === 'trash'
                      ? 'bg-black text-white shadow-xs'
                      : 'text-zinc-600 hover:text-black'
                  }`}
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Trash ({trashedCount})</span>
                </button>
              </div>
            )}

            {downloadAllProgress ? (
              <>
                <button
                  type="button"
                  disabled
                  className="inline-flex items-center space-x-1.5 h-8 px-3 rounded-lg bg-black text-white text-xs font-semibold opacity-90 whitespace-nowrap shrink-0"
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                  <span>Download All</span>
                </button>
                <button
                  type="button"
                  onClick={handleCancelDownloadAll}
                  className="inline-flex items-center space-x-1 h-8 px-2.5 rounded-lg border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-xs font-medium text-black transition-colors whitespace-nowrap shrink-0"
                  title="Cancel bulk download"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleDownloadAll}
                disabled={loading || filteredTotal === 0}
                className="inline-flex items-center space-x-1.5 h-8 px-3 rounded-lg bg-black hover:bg-zinc-800 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                title="Bundle and download all listed corpus ZIPs in one .zip archive"
              >
                <Download className="w-3.5 h-3.5 text-white shrink-0" />
                <span>Download All</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Dedicated Search & Filter Bar */}
        <div className="pt-3.5 border-t border-zinc-100 flex flex-wrap items-center gap-2.5">
          {/* Search Box (Contributor name, email, user ID, filename, batch ID) */}
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(0);
                setMatchingSelectionHint(null);
              }}
              placeholder="Search contributor, email, ID, file..."
              aria-label="Search contributor, email, ID, or filename"
              className="w-full bg-[#FAFAFA] border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg pl-8 pr-7 py-1.5 text-xs text-black placeholder-zinc-400 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setCurrentPage(0);
                  setMatchingSelectionHint(null);
                }}
                className="absolute right-2 top-2 text-zinc-400 hover:text-black transition-colors"
                title="Clear search"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Admin Contributor Picker (Grouped into Contributors & Admins) */}
          {isAdmin && !adminFilterMineOnly && contributors.length > 0 && (
              <div ref={contributorDropdownRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const willOpen = !isContributorMenuOpen;
                    setIsContributorMenuOpen(willOpen);
                    if (willOpen) {
                      void refreshContributorsDirectory(false);
                    }
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={isContributorMenuOpen}
                  aria-label="Filter by contributor"
                  className="inline-flex items-center justify-between gap-2 bg-[#FAFAFA] hover:bg-zinc-100 border border-zinc-300 focus:border-black focus:outline-none text-zinc-800 rounded-lg pl-2.5 pr-2.5 py-1.5 text-xs transition-colors min-w-[200px] max-w-[280px]"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    {selectedContributor ? (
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
                    ) : (
                      <Users className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    )}
                    <span className="truncate font-medium text-zinc-900">
                      {selectedContributor
                        ? selectedContributor.full_name ||
                          selectedContributor.email ||
                          `User ${selectedContributor.id.slice(0, 8)}`
                        : `All Contributors (${contributors.length})`}
                    </span>
                    {selectedContributor && isAdminContributor(selectedContributor) && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase tracking-wider bg-black text-white shrink-0">
                        Admin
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
                      onClick={() => {
                        setContributorFilter('all');
                        setCurrentPage(0);
                        setMatchingSelectionHint(null);
                        setIsContributorMenuOpen(false);
                      }}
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
                        <span>All Contributors</span>
                      </span>
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-zinc-200/80 text-zinc-800 shrink-0">
                        {contributors.length}
                      </span>
                    </button>

                    {contributorSections.map((section) => (
                      <div key={section.key} className="mt-1">
                        <div className="px-3 py-1.5 bg-zinc-50 border-y border-zinc-200 flex items-center justify-between text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-500">
                          <span className="inline-flex items-center gap-1.5">
                            {section.isAdminSection && (
                              <ShieldCheck className="w-3 h-3 text-zinc-700" />
                            )}
                            <span>{section.label}</span>
                          </span>
                          <span>{section.items.length}</span>
                        </div>
                        <div className="divide-y divide-zinc-100">
                          {section.items.map((c) => {
                            const display =
                              c.full_name || c.email || `User ${c.id.slice(0, 8)}`;
                            const showEmailSubline = Boolean(
                              c.email && c.full_name && c.email !== display
                            );
                            const isSelected = contributorFilter === c.id;
                            const rowIsAdmin = isAdminContributor(c);

                            return (
                              <button
                                key={c.id}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                onClick={() => {
                                  setContributorFilter(c.id);
                                  setCurrentPage(0);
                                  setMatchingSelectionHint(null);
                                  setIsContributorMenuOpen(false);
                                }}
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
                                  <UserAvatar
                                    name={display}
                                    avatarUrl={c.avatar_url}
                                    size="sm"
                                    className="ring-1 ring-black/5"
                                  />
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
                                          Admin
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
                                      : 'text-zinc-400'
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
          )}

          {/* Sort Order Toggle */}
          <button
            type="button"
            onClick={() => {
              setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'));
              setCurrentPage(0);
              setMatchingSelectionHint(null);
            }}
            className="inline-flex items-center space-x-1.5 bg-[#FAFAFA] hover:bg-zinc-100 border border-zinc-300 hover:border-black text-zinc-800 hover:text-black rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors shrink-0 whitespace-nowrap"
            title={
              sortOrder === 'desc'
                ? 'Sorted newest first (#N..#1). Click to switch to oldest first.'
                : 'Sorted oldest first (#1..#N). Click to switch to newest first.'
            }
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-zinc-600" />
            <span>{sortOrder === 'desc' ? 'Newest First' : 'Oldest First'}</span>
          </button>

          {/* Status Filter */}
          <div ref={statusDropdownRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setIsStatusMenuOpen((open) => !open)}
              aria-haspopup="listbox"
              aria-expanded={isStatusMenuOpen}
              aria-label="Filter by status"
              className={`inline-flex items-center justify-between gap-2 bg-[#FAFAFA] hover:bg-zinc-100 border rounded-lg px-2.5 py-1.5 text-xs transition-colors min-w-[136px] ${
                isStatusMenuOpen || statusFilter !== 'all'
                  ? 'border-black text-black'
                  : 'border-zinc-300 text-zinc-800'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                {renderStatusOptionIcon(selectedStatusOption.value)}
                <span className="truncate font-medium">
                  {selectedStatusOption.label}
                </span>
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
                className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-56 rounded-xl bg-white border border-zinc-300 shadow-lg z-30 py-1"
              >
                {statusFilterOptions.map((opt) => {
                  const isSelected = statusFilter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        setStatusFilter(opt.value);
                        setCurrentPage(0);
                        setMatchingSelectionHint(null);
                        setIsStatusMenuOpen(false);
                      }}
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
                            : 'text-zinc-400'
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

          {/* Dataset Filter */}
          {uniqueDatasets.length > 1 && (
            <div ref={datasetDropdownRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setIsDatasetMenuOpen((open) => !open)}
                aria-haspopup="listbox"
                aria-expanded={isDatasetMenuOpen}
                aria-label="Filter by dataset"
                className={`inline-flex items-center justify-between gap-2 bg-[#FAFAFA] hover:bg-zinc-100 border rounded-lg px-2.5 py-1.5 text-xs transition-colors min-w-[130px] max-w-[200px] ${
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
                        onClick={() => {
                          setDatasetFilter(ds);
                          setCurrentPage(0);
                          setMatchingSelectionHint(null);
                          setIsDatasetMenuOpen(false);
                        }}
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
      </div>

      {/* Bulk download progress bar */}
      {downloadAllProgress && (
        <div className="mb-4 p-3 rounded-lg bg-[#FAFAFA] border border-zinc-200 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-mono text-zinc-700">
            <span>Downloading &amp; bundling {downloadAllProgress.total} corpus ZIPs into a single archive...</span>
            <span className="font-bold text-black">
              {downloadAllProgress.done}/{downloadAllProgress.total} (
              {Math.round((downloadAllProgress.done / Math.max(downloadAllProgress.total, 1)) * 100)}%)
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-zinc-200 overflow-hidden">
            <div
              className="h-full bg-black transition-all duration-150"
              style={{
                width: `${Math.round((downloadAllProgress.done / Math.max(downloadAllProgress.total, 1)) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Admin-Only Audit Reference ZIP + Agent Key & One-Click Copy Prompt Workbench */}
      {isAdmin && canManageTraining && effectiveViewScope === 'quality_check' && (
        <div className="mb-4 rounded-xl border border-zinc-200 bg-[#FAFAFA] p-4 space-y-3">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {/* Left: Isolated Reference ZIP Upload */}
            <div className="rounded-lg bg-white border border-zinc-200 p-3.5 flex flex-col justify-between gap-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <FileArchive className="w-3.5 h-3.5 text-black shrink-0" />
                    <h3 className="text-xs font-bold text-black">
                      Reference Corpus ZIP (Isolated)
                    </h3>
                  </div>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    Stored separately in audit reference vault — never enters Active or contributor archives.
                  </p>
                </div>
                <input
                  ref={auditRefInputRef}
                  type="file"
                  accept=".zip,application/zip"
                  onChange={handleUploadAuditReference}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => auditRefInputRef.current?.click()}
                  disabled={uploadingAuditRef}
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-black hover:bg-zinc-800 text-white text-[11px] font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {uploadingAuditRef ? (
                    <Loader2 className="w-3 h-3 animate-spin text-white" />
                  ) : (
                    <Upload className="w-3 h-3 text-white" />
                  )}
                  <span>{auditReference ? 'Replace ZIP' : 'Upload Reference ZIP'}</span>
                </button>
              </div>

              {loadingAuditRef ? (
                <div className="text-[11px] font-mono text-zinc-500 flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin text-black" />
                  <span>Checking audit reference archive...</span>
                </div>
              ) : auditReference ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 text-[11px]">
                  <div className="min-w-0 font-mono">
                    <span className="font-semibold text-black truncate inline-block max-w-[210px] align-bottom" title={auditReference.original_filename}>
                      {auditReference.original_filename}
                    </span>
                    <span className="text-zinc-500 ml-2">
                      {formatBytes(auditReference.file_size_bytes)}
                    </span>
                    <span className="text-zinc-400 ml-2" title={auditReference.sha256}>
                      sha: {auditReference.sha256.slice(0, 8)}...
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {auditReference.download_url && (
                      <a
                        href={auditReference.download_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 h-6 px-2 rounded border border-zinc-300 hover:border-black bg-white text-[10px] font-medium text-zinc-800 hover:text-black"
                      >
                        <Download className="w-3 h-3" />
                        <span>Download</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={handleRemoveAuditReference}
                      disabled={deletingAuditRef}
                      className="inline-flex items-center gap-1 h-6 px-2 rounded border border-zinc-200 hover:border-red-400 bg-white text-[10px] font-medium text-zinc-600 hover:text-red-700 disabled:opacity-50"
                      title="Remove reference ZIP"
                    >
                      {deletingAuditRef ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Trash2 className="w-3 h-3" />
                      )}
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="pt-2 border-t border-zinc-100 text-[11px] font-mono text-zinc-500">
                  No reference archive uploaded yet. Upload a known-good <code className="text-black">.zip</code> for AI comparison.
                </div>
              )}
            </div>

            {/* Right: Agent API Key & One-Click Copy Prompt */}
            <div className="rounded-lg bg-white border border-zinc-200 p-3.5 flex flex-col justify-between gap-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Key className="w-3.5 h-3.5 text-black shrink-0" />
                    <h3 className="text-xs font-bold text-black">
                      Agent AI API Key &amp; Audit Prompt
                    </h3>
                  </div>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    Copy the prompt below into any AI/CLI agent to inspect, compare against the reference ZIP, and fix Audit items via API.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowAgentPromptPreview((p) => !p)}
                    className="h-7 px-2 rounded-lg border border-zinc-300 hover:border-black bg-white text-[11px] font-medium text-zinc-700 hover:text-black whitespace-nowrap"
                  >
                    {showAgentPromptPreview ? 'Hide Prompt' : 'Preview'}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyAgentPrompt}
                    disabled={copyingAgentKey}
                    className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-black hover:bg-zinc-800 text-white text-[11px] font-semibold transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    {copiedAgentTarget === 'agent_prompt' ? (
                      <>
                        <Check className="w-3 h-3 text-white" />
                        <span>Prompt Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-white" />
                        <span>Copy Agent Prompt</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 text-[11px]">
                {agentKeys.length > 0 ? (
                  <>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <select
                        value={selectedAgentKeyId}
                        onChange={(e) => setSelectedAgentKeyId(e.target.value)}
                        aria-label="Select Agent API key"
                        className="h-6 bg-[#FAFAFA] border border-zinc-300 rounded px-2 text-[11px] font-mono text-black max-w-[205px]"
                      >
                        {agentKeys.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.name} ({k.key_prefix}...)
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleCopyAgentKey}
                        disabled={copyingAgentKey || !selectedAgentKeyObj?.can_copy}
                        title={
                          selectedAgentKeyObj?.can_copy
                            ? 'Copy Agent API key'
                            : 'Only the admin who created this key can copy it; click New Key to create your own.'
                        }
                        className="inline-flex items-center gap-1 h-6 px-2 rounded border border-zinc-300 hover:border-black bg-white text-[10px] font-semibold text-black disabled:opacity-45 whitespace-nowrap"
                      >
                        {copiedAgentTarget === 'agent_key' ? (
                          <>
                            <Check className="w-3 h-3" />
                            <span>Key Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy Key</span>
                          </>
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleGenerateAgentKeyForPanel('Audit Agent Key')}
                      disabled={generatingAgentKey}
                      className="h-6 px-2 rounded border border-zinc-200 hover:border-black bg-zinc-50 text-[10px] font-medium text-zinc-700 hover:text-black whitespace-nowrap"
                    >
                      {generatingAgentKey ? 'Creating...' : '+ New Key'}
                    </button>
                  </>
                ) : (
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="font-mono text-zinc-500">
                      No active CLI key found for your admin account.
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleGenerateAgentKeyForPanel('Audit Agent Key')}
                      disabled={generatingAgentKey}
                      className="inline-flex items-center gap-1 h-6 px-2.5 rounded bg-black text-white text-[10px] font-semibold whitespace-nowrap"
                    >
                      {generatingAgentKey ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Key className="w-3 h-3" />
                      )}
                      <span>Generate Agent Key</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {showAgentPromptPreview && (
            <pre className="p-3 rounded-lg bg-white border border-zinc-200 text-[11px] font-mono text-zinc-800 overflow-x-auto max-h-56 overflow-y-auto leading-relaxed">
              {previewAgentPromptText}
            </pre>
          )}
        </div>
      )}

      {/* Admin-Only Training Queue API / Notebook Quick Banner */}
      {isAdmin && canManageTraining && effectiveViewScope === 'training' && (
        <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-white border border-zinc-200 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-xs text-zinc-700 min-w-0">
            <Terminal className="w-3.5 h-3.5 text-black shrink-0" />
            <span>
              Pull strictly <strong className="text-black">Training Queue</strong> batches (separate from <code className="font-mono text-[11px] bg-zinc-100 px-1 rounded">--all-batches</code> testing) into Colab, Modal, or GPU scripts using <code className="font-mono text-[11px] bg-zinc-100 px-1 rounded">?action=training_queue</code>.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowTrainingGuideModal(true)}
            className="inline-flex items-center gap-1.5 h-7 px-3 rounded-lg bg-black hover:bg-zinc-800 text-white text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3 h-3 text-white" />
            <span>Training API / Notebook Guide</span>
          </button>
        </div>
      )}

      {/* Bulk Selection & Delete Action Bar (Admin only; kept mounted when uploads exist for zero vertical shift) */}
      {isAdmin && (uploads.length > 0 || filteredUploads.length > 0 || selectedIds.size > 0) && (
        <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#FAFAFA] border border-zinc-200/90 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => void handleToggleSelectAllVisible()}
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
              <span className="text-[11px] font-mono text-zinc-600">
                {matchingSelectionHint}
              </span>
            )}

            {selectedIds.size > 0 ? (
              <>
                <span className="px-2.5 py-1 rounded-md bg-black text-white font-mono text-[11px] font-semibold">
                  {selectedIds.size} selected
                </span>
                <button
                  type="button"
                  onClick={handleClearSelection}
                  disabled={Boolean(deleteProgress)}
                  className="px-2 py-1 rounded-md text-xs text-zinc-600 hover:text-black hover:bg-zinc-200/60 transition-colors disabled:opacity-50"
                >
                  Clear Selection
                </button>
              </>
            ) : (
              <span className="text-[11px] text-zinc-500">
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

          {selectedIds.size > 0 && (
            effectiveViewScope === 'trash' ? (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void runTrashOrRestoreIds(Array.from(selectedIds), false)}
                  disabled={Boolean(deleteProgress)}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-black text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-black shrink-0" />
                  <span>Restore ({selectedIds.size})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPendingPermanentDeleteIds(Array.from(selectedIds))}
                  disabled={Boolean(deleteProgress)}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5 text-white shrink-0" />
                  <span>Delete Permanently ({selectedIds.size})</span>
                </button>
              </div>
            ) : canManageTraining && effectiveViewScope === 'quality_check' ? (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void runTrainingStatusIds(Array.from(selectedIds), 'in_training')}
                  disabled={Boolean(deleteProgress)}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-black hover:bg-zinc-800 text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Layers className="w-3.5 h-3.5 text-white shrink-0" />
                  <span>Send to Training ({selectedIds.size})</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runQualityStatusIds(Array.from(selectedIds), {
                      inQualityQueue: null,
                      qualityStatus: 'quality_passed',
                      action: 'mark_quality_passed',
                    })
                  }
                  disabled={Boolean(deleteProgress)}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-black text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-black shrink-0" />
                  <span>Mark Quality Passed ({selectedIds.size})</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runQualityStatusIds(Array.from(selectedIds), {
                      inQualityQueue: false,
                      qualityStatus: null,
                      action: 'move_to_active',
                    })
                  }
                  disabled={Boolean(deleteProgress)}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-zinc-700 hover:text-black text-xs font-medium shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                  <span>Move to Active ({selectedIds.size})</span>
                </button>
                <button
                  type="button"
                  onClick={() => void runTrashOrRestoreIds(Array.from(selectedIds), true)}
                  disabled={Boolean(deleteProgress)}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-black text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5 text-white shrink-0" />
                  <span>Move to Trash ({selectedIds.size})</span>
                </button>
              </div>
            ) : canManageTraining && effectiveViewScope === 'training' ? (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void runTrainingStatusIds(Array.from(selectedIds), 'completed')}
                  disabled={Boolean(deleteProgress)}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-black hover:bg-zinc-800 text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-white shrink-0" />
                  <span>Mark Completed ({selectedIds.size})</span>
                </button>
                <button
                  type="button"
                  onClick={() => void runTrainingStatusIds(Array.from(selectedIds), 'none')}
                  disabled={Boolean(deleteProgress)}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-black text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-black shrink-0" />
                  <span>Return to Active ({selectedIds.size})</span>
                </button>
                <button
                  type="button"
                  onClick={() => void runTrashOrRestoreIds(Array.from(selectedIds), true)}
                  disabled={Boolean(deleteProgress)}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-black text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5 text-white shrink-0" />
                  <span>Move to Trash ({selectedIds.size})</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canManageTraining && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void runQualityStatusIds(Array.from(selectedIds), {
                          inQualityQueue: true,
                          qualityStatus: 'in_quality_check',
                          action: 'send_to_quality_check',
                        })
                      }
                      disabled={Boolean(deleteProgress)}
                      className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-black text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-black shrink-0" />
                      <span>Send to Quality Check ({selectedIds.size})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void runTrainingStatusIds(Array.from(selectedIds), 'in_training')}
                      disabled={Boolean(deleteProgress)}
                      className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-black hover:bg-zinc-800 text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Layers className="w-3.5 h-3.5 text-white shrink-0" />
                      <span>Send to Training ({selectedIds.size})</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void runTrashOrRestoreIds(Array.from(selectedIds), true)}
                  disabled={Boolean(deleteProgress)}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-black text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5 text-white shrink-0" />
                  <span>Move to Trash ({selectedIds.size})</span>
                </button>
              </div>
            )
          )}
        </div>
      )}

      {/* Bulk action progress bar (Move to Trash / Restore / Permanent Delete) */}
      {deleteProgress && (
        <div className="mb-4 p-3 rounded-lg bg-[#FAFAFA] border border-zinc-300 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-700">
            <span className="flex items-center space-x-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-black" />
              <span>
                {isCancellingDelete
                  ? `Cancelling after current batch (${deleteProgress.processed} / ${deleteProgress.total})...`
                  : bulkActionMode === 'to_quality_check'
                    ? `Sending ${deleteProgress.processed} / ${deleteProgress.total} to Quality Check...`
                    : bulkActionMode === 'mark_quality_passed'
                      ? `Marking ${deleteProgress.processed} / ${deleteProgress.total} as Quality Passed...`
                      : bulkActionMode === 'mark_needs_fix'
                        ? `Updating Quality status for ${deleteProgress.processed} / ${deleteProgress.total}...`
                        : bulkActionMode === 'move_qc_to_active'
                          ? `Moving ${deleteProgress.processed} / ${deleteProgress.total} back to Active Corpus...`
                          : bulkActionMode === 'to_training'
                            ? `Sending ${deleteProgress.processed} / ${deleteProgress.total} to Training Queue...`
                            : bulkActionMode === 'mark_completed'
                              ? `Marking ${deleteProgress.processed} / ${deleteProgress.total} as Completed...`
                              : bulkActionMode === 'return_to_active'
                                ? `Returning ${deleteProgress.processed} / ${deleteProgress.total} to Active Corpus...`
                                : bulkActionMode === 'trash'
                                  ? `Moving ${deleteProgress.processed} / ${deleteProgress.total} to Trash...`
                                  : bulkActionMode === 'restore'
                                    ? `Restoring ${deleteProgress.processed} / ${deleteProgress.total} to Active Corpus...`
                                    : `Deleting ${deleteProgress.processed} / ${deleteProgress.total} from Storage & Database...`}
              </span>
            </span>
            <div className="flex items-center gap-3">
              <span className="font-bold text-black">
                {bulkActionMode === 'delete'
                  ? `Storage: ${deleteProgress.storageDeletedCount} • DB: ${deleteProgress.dbDeletedCount}`
                  : `Updated: ${deleteProgress.dbDeletedCount}`}
                {deleteProgress.failedCount > 0 ? ` • Failed: ${deleteProgress.failedCount}` : ''}
              </span>
              <button
                type="button"
                onClick={handleCancelBulkDelete}
                disabled={isCancellingDelete}
                className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md border border-zinc-300 hover:border-black bg-white hover:bg-zinc-100 text-xs font-sans font-medium text-zinc-800 hover:text-black transition-colors disabled:opacity-50"
              >
                <X className="w-3 h-3" />
                <span>{isCancellingDelete ? 'Cancelling...' : 'Cancel'}</span>
              </button>
            </div>
          </div>
          <div className="w-full h-1.5 rounded-full bg-zinc-200 overflow-hidden">
            <div
              className="h-full bg-black transition-all duration-150"
              style={{
                width: `${Math.round((deleteProgress.processed / Math.max(deleteProgress.total, 1)) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Delete success banner */}
      {deleteSuccessMessage && (
        <div className="mb-4 p-3 rounded-lg bg-zinc-50 border border-zinc-300 text-black text-xs flex items-center justify-between gap-2">
          <div className="flex items-center space-x-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-black" />
            <span>{deleteSuccessMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setDeleteSuccessMessage(null)}
            className="text-zinc-500 hover:text-black"
            aria-label="Dismiss delete summary"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Error alert */}
      {errorMessage && (
        <div className="mb-4 p-3 rounded-xl bg-[#FAFAFA] border border-zinc-200 text-black text-xs flex items-center justify-between gap-3">
          <div className="flex items-center space-x-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 text-black" />
            <span className="truncate sm:whitespace-normal">{errorMessage}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              className="px-2.5 py-1 rounded-md border border-zinc-300 hover:border-black bg-white text-[11px] font-semibold text-black transition-colors cursor-pointer disabled:opacity-50"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-zinc-500 hover:text-black cursor-pointer"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Scrollable Table Container with Sticky Header (steady height prevents page jump across tabs) */}
      <div
        ref={tableContainerRef}
        onScroll={handleTableScroll}
        className={`${
          isAdmin ? 'h-[460px]' : 'max-h-[500px]'
        } overflow-y-auto overflow-x-auto lg:overflow-x-visible rounded-xl border border-zinc-200/90 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.02)]`}
      >
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 z-20 bg-[#FAFAFA] shadow-[0_1px_0_0_#e4e4e7]">
            <tr className="bg-[#FAFAFA] text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
              {isAdmin && (
                <th className="py-3 pl-3 pr-1.5 w-8">
                  <input
                    ref={selectAllCheckboxRef}
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={handleToggleSelectCurrentPage}
                    disabled={filteredUploads.length === 0 || Boolean(deleteProgress)}
                    aria-label="Select all visible archives on this page"
                    className="h-3.5 w-3.5 rounded border-zinc-300 text-black focus:ring-black cursor-pointer accent-black"
                  />
                </th>
              )}
              <th className="py-3 px-2.5 whitespace-nowrap">Archive / Filename</th>
              {isAdmin && !adminFilterMineOnly && (
                <th className="py-3 px-2.5 whitespace-nowrap">Contributor</th>
              )}
              <th className="hidden 2xl:table-cell py-3 px-2.5 whitespace-nowrap">Dataset / Model</th>
              <th className="hidden xl:table-cell py-3 px-2.5 whitespace-nowrap">Size</th>
              <th className="py-3 px-2.5 whitespace-nowrap">Status</th>
              <th className="hidden md:table-cell py-3 px-2.5 whitespace-nowrap">Timestamp</th>
              <th className="py-3 pl-2 pr-3 text-right whitespace-nowrap w-[1%]">Action</th>
            </tr>
          </thead>
          <tbody className="relative z-0 text-xs">
            {loading && uploads.length === 0 ? (
              <tr>
                <td colSpan={isAdmin && !adminFilterMineOnly ? 8 : isAdmin ? 7 : 6} className="py-12 text-center text-zinc-500">
                  <div className="flex flex-col items-center justify-center space-y-2">
                    <Loader2 className="w-5 h-5 text-black animate-spin" />
                    <span className="font-mono text-xs text-zinc-600">Loading archive records...</span>
                  </div>
                </td>
              </tr>
            ) : filteredUploads.length === 0 ? (
              <tr>
                <td
                  colSpan={isAdmin && !adminFilterMineOnly ? 8 : isAdmin ? 7 : 6}
                  className={`${isAdmin ? 'h-[390px] align-middle' : 'py-12'} text-center text-zinc-500`}
                >
                  <div className="flex flex-col items-center justify-center space-y-2">
                    <FileArchive className="w-8 h-8 text-zinc-300" />
                    <p className="font-medium text-zinc-700">
                      {hasSecondaryFilters
                        ? 'No matching corpus archives found'
                        : effectiveViewScope === 'trash'
                          ? 'Trash is empty'
                          : canManageTraining && effectiveViewScope === 'quality_check'
                            ? 'Quality Check queue is empty'
                            : canManageTraining && effectiveViewScope === 'training'
                              ? 'Training Queue is empty'
                              : 'No corpus archives found'}
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      {hasSecondaryFilters ? (
                        'Try switching tabs or resetting the active search, contributor, status, or dataset filters.'
                      ) : effectiveViewScope === 'trash' ? (
                        'Trashed corpus .zip archives appear here until restored or deleted permanently.'
                      ) : canManageTraining && effectiveViewScope === 'quality_check' ? (
                        'Filter by a contributor in Active, select archives, and click Send to Quality Check to inspect and verify via UI or API.'
                      ) : canManageTraining && effectiveViewScope === 'training' ? (
                        'Select archives in Active and click Send to Training to stage batches for model training.'
                      ) : (
                        <>
                          Upload your first{' '}
                          <code className="text-black font-mono bg-zinc-100 px-1 rounded">corpus.zip</code>{' '}
                          using the zone above.
                        </>
                      )}
                    </p>
                    {hasSecondaryFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setContributorFilter('all');
                          setStatusFilter('all');
                          setDatasetFilter('all');
                          setCurrentPage(0);
                          setMatchingSelectionHint(null);
                        }}
                        className="mt-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-md border border-zinc-300 hover:border-black bg-white text-xs font-medium text-zinc-800 hover:text-black transition-colors"
                      >
                        Reset Filters
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              <>
                {topSpacerHeight > 0 && (
                  <tr aria-hidden="true" style={{ height: `${topSpacerHeight}px` }}>
                    <td colSpan={isAdmin && !adminFilterMineOnly ? 8 : isAdmin ? 7 : 6} className="p-0 border-0" />
                  </tr>
                )}
                {renderedUploads.map((upload, idx) => {
                  const display = uploadDisplayById.get(upload.id);
                  const isMine = upload.uploaded_by === user?.id;
                  const showContributorColumn = Boolean(isAdmin && !adminFilterMineOnly);

                  return (
                    <UploadTableRow
                      key={upload.id}
                      id={upload.id}
                      serialNumber={display?.displaySerial ?? serialById.get(upload.id) ?? 1}
                      corpusSeq={upload.corpus_seq ?? null}
                      primaryFilename={display?.primaryFilename ?? upload.original_filename}
                      originalFilename={upload.original_filename}
                      storagePath={upload.storage_path}
                      uploaderName={
                        display?.uploaderName || `User ${upload.uploaded_by.slice(0, 8)}`
                      }
                      uploaderEmail={upload.uploader_profile?.email ?? null}
                      uploaderAvatarUrl={display?.uploaderAvatarUrl ?? null}
                      isMine={isMine}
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
                      isDeleteDisabled={Boolean(deleteProgress)}
                      isStatusMenuOpen={openRowStatusMenu?.uploadId === upload.id}
                      measureRowRef={idx === 0 ? measureRowRef : undefined}
                      onToggleSelect={handleToggleRowSelection}
                      onOpenStatusMenu={handleOpenRowStatusMenu}
                      onDownload={handleDownloadRow}
                      onSendToQualityCheck={handleSendSingleToQualityCheck}
                      onMarkQualityPassed={handleMarkSingleQualityPassed}
                      onMoveQcToActive={handleMoveSingleQcToActive}
                      onSendToTraining={handleSendSingleToTraining}
                      onMarkCompleted={handleMarkSingleCompleted}
                      onReturnToActive={handleReturnSingleToActive}
                      onMoveToTrash={handleMoveSingleToTrash}
                      onRestore={handleRestoreSingle}
                      onDeleteForeverSingle={handleDeleteForeverSingle}
                    />
                  );
                })}
                {bottomSpacerHeight > 0 && (
                  <tr aria-hidden="true" style={{ height: `${bottomSpacerHeight}px` }}>
                    <td colSpan={isAdmin && !adminFilterMineOnly ? 8 : isAdmin ? 7 : 6} className="p-0 border-0" />
                  </tr>
                )}
              </>
            )}
          </tbody>
        </table>
      </div>

      {/* Server-Side Pagination Footer (1M+ scale) */}
      {filteredTotal > 0 && (
        <div className="mt-3 pt-3 border-t border-zinc-100 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-mono text-[11px] text-zinc-600">
            Showing{' '}
            <span className="font-semibold text-black tabular-nums">
              {(currentPage * SERVER_PAGE_SIZE + 1).toLocaleString()}–
              {Math.min((currentPage + 1) * SERVER_PAGE_SIZE, filteredTotal).toLocaleString()}
            </span>{' '}
            of{' '}
            <span className="font-semibold text-black tabular-nums">
              {filteredTotal.toLocaleString()}
            </span>{' '}
            {filteredTotal === 1 ? 'archive' : 'archives'}
          </div>
          {totalPages > 1 && (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setCurrentPage(0);
                  if (tableContainerRef.current) tableContainerRef.current.scrollTop = 0;
                  setScrollTop(0);
                }}
                disabled={currentPage === 0 || isRefreshing}
                className="h-7 px-2 rounded-md border border-zinc-300 hover:border-black bg-white text-[11px] font-medium text-zinc-800 hover:text-black transition-colors disabled:opacity-40"
              >
                First
              </button>
              <button
                type="button"
                onClick={() => {
                  setCurrentPage((p) => Math.max(0, p - 1));
                  if (tableContainerRef.current) tableContainerRef.current.scrollTop = 0;
                  setScrollTop(0);
                }}
                disabled={currentPage === 0 || isRefreshing}
                className="h-7 px-2.5 rounded-md border border-zinc-300 hover:border-black bg-white text-[11px] font-medium text-zinc-800 hover:text-black transition-colors disabled:opacity-40"
              >
                Prev
              </button>
              <span className="px-2 font-mono text-[11px] text-zinc-700 tabular-nums">
                Page{' '}
                <span className="font-semibold text-black">
                  {(currentPage + 1).toLocaleString()}
                </span>{' '}
                / {totalPages.toLocaleString()}
              </span>
              <button
                type="button"
                onClick={() => {
                  setCurrentPage((p) => Math.min(totalPages - 1, p + 1));
                  if (tableContainerRef.current) tableContainerRef.current.scrollTop = 0;
                  setScrollTop(0);
                }}
                disabled={currentPage >= totalPages - 1 || isRefreshing}
                className="h-7 px-2.5 rounded-md border border-zinc-300 hover:border-black bg-white text-[11px] font-medium text-zinc-800 hover:text-black transition-colors disabled:opacity-40"
              >
                Next
              </button>
              <button
                type="button"
                onClick={() => {
                  setCurrentPage(totalPages - 1);
                  if (tableContainerRef.current) tableContainerRef.current.scrollTop = 0;
                  setScrollTop(0);
                }}
                disabled={currentPage >= totalPages - 1 || isRefreshing}
                className="h-7 px-2 rounded-md border border-zinc-300 hover:border-black bg-white text-[11px] font-medium text-zinc-800 hover:text-black transition-colors disabled:opacity-40"
              >
                Last
              </button>
            </div>
          )}
        </div>
      )}

      {/* Portal Popover Menu for Row Status Updates (never clipped by scroll container) */}
      {canManageTraining &&
        openRowStatusMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-row-status-menu="true"
            role="menu"
            aria-label="Update archive status"
            style={{
              top: `${openRowStatusMenu.top}px`,
              left: `${openRowStatusMenu.left}px`,
              transform: openRowStatusMenu.openUpwards ? 'translateY(-100%)' : undefined,
            }}
            className="fixed z-50 w-48 rounded-xl bg-white border border-zinc-200 shadow-lg ring-1 ring-black/5 p-1.5"
          >
            <div className="px-2 py-1 text-[9px] font-mono font-bold uppercase tracking-wider text-zinc-400">
              Update Status
            </div>
            <div className="space-y-0.5 mt-0.5">
              {ROW_STATUS_OPTIONS.map((opt) => {
                const isCurrent = openRowStatusMenu.currentValue === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isCurrent}
                    onClick={() => {
                      const targetId = openRowStatusMenu.uploadId;
                      setOpenRowStatusMenu(null);
                      if (!isCurrent) {
                        void handleUpdateStatus(targetId, opt.value);
                      }
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between gap-2 transition-colors ${
                      isCurrent
                        ? 'bg-zinc-100 text-black'
                        : 'text-zinc-700 hover:bg-zinc-50 hover:text-black'
                    }`}
                  >
                    <span className="flex items-start gap-2 min-w-0">
                      <span className="mt-0.5">{renderStatusOptionIcon(opt.value)}</span>
                      <span className="min-w-0">
                        <span
                          className={`block text-xs leading-tight ${
                            isCurrent ? 'font-semibold text-black' : 'font-medium'
                          }`}
                        >
                          {opt.label}
                        </span>
                        <span className="block text-[10px] text-zinc-400 leading-tight mt-0.5">
                          {opt.hint}
                        </span>
                      </span>
                    </span>
                    {isCurrent && <Check className="w-3.5 h-3.5 text-black shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}

      {/* Admin-Only Training Queue API / Notebook Guide Modal */}
      {isAdmin && canManageTraining && showTrainingGuideModal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="training-guide-modal-title"
        >
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl bg-white border border-zinc-300 shadow-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-200">
              <div>
                <h3 id="training-guide-modal-title" className="text-base font-bold text-black flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-black" />
                  <span>Training Queue API, CLI &amp; Notebook Guide</span>
                </h3>
                <p className="text-xs text-zinc-600 mt-1">
                  Pull ONLY curated <code className="font-mono text-black bg-zinc-100 px-1 rounded">in_training</code> archives into your training script, Jupyter/Colab notebook, or GPU runtime.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTrainingGuideModal(false)}
                className="text-zinc-500 hover:text-black p-1"
                aria-label="Close Training Guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Key Selector & Copy Bar */}
            <div className="p-3 rounded-lg bg-[#FAFAFA] border border-zinc-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <Key className="w-3.5 h-3.5 text-black shrink-0" />
                <span className="font-semibold text-black">API Key:</span>
                {agentKeys.length > 0 ? (
                  <>
                    <select
                      value={selectedAgentKeyId}
                      onChange={(e) => setSelectedAgentKeyId(e.target.value)}
                      className="h-7 bg-white border border-zinc-300 rounded px-2 text-[11px] font-mono text-black"
                    >
                      {agentKeys.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.name} ({k.key_prefix}...)
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleCopyAgentKey}
                      disabled={copyingAgentKey || !selectedAgentKeyObj?.can_copy}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-zinc-300 hover:border-black bg-white text-[11px] font-semibold text-black disabled:opacity-45"
                    >
                      {copiedAgentTarget === 'agent_key' ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>Key Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy Key</span>
                        </>
                      )}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleGenerateAgentKeyForPanel('Training Notebook Key')}
                    disabled={generatingAgentKey}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded bg-black text-white text-[11px] font-semibold"
                  >
                    <Key className="w-3 h-3" />
                    <span>{generatingAgentKey ? 'Generating...' : 'Generate Key'}</span>
                  </button>
                )}
              </div>
              <span className="text-[10px] font-mono text-zinc-500">
                Copy buttons automatically embed your selected owned key when available.
              </span>
            </div>

            {/* Cell 1: Python / Notebook Cell */}
            <div className="rounded-lg border border-zinc-200 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-black">1. Notebook / Python Cell (Pull &amp; Extract Training Queue)</h4>
                  <p className="text-[11px] text-zinc-600">Works in Google Colab, Modal, Jupyter, or any GPU instance with stdlib Python.</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyTrainingSnippet('notebook')}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-black text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
                >
                  {copiedAgentTarget === 'training_notebook' ? (
                    <>
                      <Check className="w-3 h-3 text-white" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3 text-white" />
                      <span>Copy Python</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 rounded-md bg-[#FAFAFA] border border-zinc-200 text-[11px] font-mono text-black overflow-x-auto max-h-60 overflow-y-auto leading-relaxed">
                {trainingSnippets.notebookPython}
              </pre>
            </div>

            {/* Cell 2: Repo CLI Commands */}
            <div className="rounded-lg border border-zinc-200 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-black">2. CLI Commands (Training Queue Pull + Mark Completed)</h4>
                  <p className="text-[11px] text-zinc-600">Distinct from <code className="font-mono text-black">--all-batches</code> testing.</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyTrainingSnippet('cli')}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-zinc-300 hover:border-black bg-white text-black text-[11px] font-semibold whitespace-nowrap shrink-0"
                >
                  {copiedAgentTarget === 'training_cli' ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy CLI</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 rounded-md bg-[#FAFAFA] border border-zinc-200 text-[11px] font-mono text-black overflow-x-auto leading-relaxed">
                {trainingSnippets.cliWorkflow}
              </pre>
            </div>

            {/* Cell 3: Direct REST API */}
            <div className="rounded-lg border border-zinc-200 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-black">3. Direct REST Calls (Inspect Queue &amp; Mark Completed)</h4>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyTrainingSnippet('curl')}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-zinc-300 hover:border-black bg-white text-black text-[11px] font-semibold whitespace-nowrap shrink-0"
                >
                  {copiedAgentTarget === 'training_curl' ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy curl</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 rounded-md bg-[#FAFAFA] border border-zinc-200 text-[11px] font-mono text-black overflow-x-auto leading-relaxed">
                {trainingSnippets.curlCheckAndComplete}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Destructive Permanent Delete Confirmation Modal (Admin only) */}
      {isAdmin && pendingPermanentDeleteIds && pendingPermanentDeleteIds.length > 0 && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-bulk-delete-title"
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-zinc-300 shadow-xl p-6 space-y-4">
            <div className="flex items-start space-x-3">
              <div className="p-2 rounded-lg bg-red-50 border border-red-200 text-red-700 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3
                  id="confirm-bulk-delete-title"
                  className="text-base font-bold text-black"
                >
                  Permanently Delete {pendingPermanentDeleteIds.length} Archive
                  {pendingPermanentDeleteIds.length === 1 ? '' : 's'}?
                </h3>
                <p className="text-xs text-zinc-600 mt-1 leading-relaxed">
                  This will permanently remove the selected{' '}
                  <code className="font-mono text-black bg-zinc-100 px-1 rounded">.zip</code>{' '}
                  files from <strong className="text-black">Supabase Storage</strong> (
                  <code className="font-mono text-black">{BUCKET_NAME}</code>) AND delete their rows from the{' '}
                  <strong className="text-black">Database</strong> (including linked index batches and cases). This cannot be undone.
                </p>
              </div>
            </div>

            {selectedContributorBreakdown.length > 0 && (
              <div className="p-3 rounded-lg bg-[#FAFAFA] border border-zinc-200 text-xs space-y-1.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                  Selected Scope
                </div>
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {selectedContributorBreakdown.map((item) => (
                    <div
                      key={item.label}
                      className="flex items-center justify-between text-zinc-800"
                    >
                      <span className="truncate pr-2">{item.label}</span>
                      <span className="font-mono font-semibold text-black shrink-0">
                        {item.count} {item.count === 1 ? 'file' : 'files'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200">
              <button
                type="button"
                onClick={() => setPendingPermanentDeleteIds(null)}
                className="px-3.5 py-2 rounded-lg border border-zinc-300 hover:border-black bg-white text-xs font-medium text-zinc-800 hover:text-black transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmBulkDelete}
                className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shadow-xs transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5 text-white" />
                <span>
                  Delete {pendingPermanentDeleteIds.length} Permanently
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
