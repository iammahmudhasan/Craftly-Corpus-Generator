import React from 'react';
import {
  CheckCircle2,
  Download,
  Layers,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { QualityStatus, UploadStatus } from '../../../../types/database';

export interface UploadRowActionsProps {
  id: string;
  corpusSeq: number | null;
  originalFilename: string;
  storagePath: string;
  status: UploadStatus;
  qualityStatus: QualityStatus;
  isAdmin: boolean;
  canManageTraining: boolean;
  isQualityView: boolean;
  isTrainingView: boolean;
  isTrashView: boolean;
  isDownloading: boolean;
  isDeleteDisabled: boolean;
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

export const UploadRowActions: React.FC<UploadRowActionsProps> = ({
  id,
  corpusSeq,
  originalFilename,
  storagePath,
  status,
  qualityStatus,
  isAdmin,
  canManageTraining,
  isQualityView,
  isTrainingView,
  isTrashView,
  isDownloading,
  isDeleteDisabled,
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
}) => {
  if (isAdmin && canManageTraining && isQualityView) {
    return (
      <div className="inline-flex flex-col items-end max-md:items-start gap-1">
        <div className="inline-flex max-md:flex-wrap items-center justify-end max-md:justify-start gap-1.5">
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
        <div className="inline-flex max-md:flex-wrap items-center justify-end max-md:justify-start gap-1">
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
    );
  }

  if (isAdmin && canManageTraining && isTrainingView) {
    return (
      <div className="inline-flex flex-col items-end max-md:items-start gap-1">
        <div className="inline-flex max-md:flex-wrap items-center justify-end max-md:justify-start gap-1.5">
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
        <div className="inline-flex max-md:flex-wrap items-center justify-end max-md:justify-start gap-1">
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
    );
  }

  return (
    <div className="inline-flex max-md:flex-wrap items-center justify-end max-md:justify-start gap-1.5">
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
  );
};
