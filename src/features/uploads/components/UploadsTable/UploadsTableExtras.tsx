import React from 'react';
import { createPortal } from 'react-dom';
import { Check, FileArchive, Loader2 } from 'lucide-react';
import { SERVER_PAGE_SIZE, type UploadViewScope } from '../../../../lib/bulkDelete';
import type { RowStatusChoice, RowStatusMenuState } from '../../useUploadsUiInteractions';

export interface UploadsTablePaginationFooterProps {
  filteredTotal: number;
  currentPage: number;
  totalPages: number;
  isRefreshing: boolean;
  onGoToPage: (nextPage: number) => void;
}

export const UploadsTablePaginationFooter: React.FC<UploadsTablePaginationFooterProps> = ({
  filteredTotal,
  currentPage,
  totalPages,
  isRefreshing,
  onGoToPage,
}) => {
  if (filteredTotal <= 0) return null;
  return (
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
            onClick={() => onGoToPage(0)}
            disabled={currentPage === 0 || isRefreshing}
            className="h-7 px-2 rounded-md border border-zinc-300 hover:border-black bg-white text-[11px] font-medium text-zinc-800 hover:text-black transition-colors disabled:opacity-40"
          >
            First
          </button>
          <button
            type="button"
            onClick={() => onGoToPage(Math.max(0, currentPage - 1))}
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
            onClick={() => onGoToPage(Math.min(totalPages - 1, currentPage + 1))}
            disabled={currentPage >= totalPages - 1 || isRefreshing}
            className="h-7 px-2.5 rounded-md border border-zinc-300 hover:border-black bg-white text-[11px] font-medium text-zinc-800 hover:text-black transition-colors disabled:opacity-40"
          >
            Next
          </button>
          <button
            type="button"
            onClick={() => onGoToPage(totalPages - 1)}
            disabled={currentPage >= totalPages - 1 || isRefreshing}
            className="h-7 px-2 rounded-md border border-zinc-300 hover:border-black bg-white text-[11px] font-medium text-zinc-800 hover:text-black transition-colors disabled:opacity-40"
          >
            Last
          </button>
        </div>
      )}
    </div>
  );
};

export const UploadsTableEmptyOrLoadingRow: React.FC<{
  loading: boolean;
  colSpan: number;
  isAdmin: boolean;
  hasSecondaryFilters: boolean;
  effectiveViewScope: UploadViewScope;
  canManageTraining: boolean;
  onResetFilters: () => void;
}> = ({
  loading,
  colSpan,
  isAdmin,
  hasSecondaryFilters,
  effectiveViewScope,
  canManageTraining,
  onResetFilters,
}) => {
  if (loading) {
    return (
      <tr className="max-md:block">
        <td colSpan={colSpan} className="py-12 text-center text-zinc-500 max-md:block">
          <div className="flex flex-col items-center justify-center space-y-2">
            <Loader2 className="w-5 h-5 text-black animate-spin" />
            <span className="font-mono text-xs text-zinc-600">Loading archive records...</span>
          </div>
        </td>
      </tr>
    );
  }

  return (
    <tr className="max-md:block">
      <td
        colSpan={colSpan}
        className={`${isAdmin ? 'h-[390px] align-middle' : 'py-12'} text-center text-zinc-500 max-md:flex max-md:items-center max-md:justify-center`}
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
              onClick={onResetFilters}
              className="mt-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-md border border-zinc-300 hover:border-black bg-white text-xs font-medium text-zinc-800 hover:text-black transition-colors"
            >
              Reset Filters
            </button>
          )}
        </div>
      </td>
    </tr>
  );
};

export const RowStatusPopoverPortal: React.FC<{
  canManageTraining: boolean;
  menu: RowStatusMenuState | null;
  rowStatusOptions: { value: RowStatusChoice; label: string; hint: string }[];
  renderStatusOptionIcon: (value: string) => React.ReactNode;
  onDismiss: () => void;
  onUpdateStatus: (uploadId: string, nextStatus: RowStatusChoice) => void;
}> = ({
  canManageTraining,
  menu,
  rowStatusOptions,
  renderStatusOptionIcon,
  onDismiss,
  onUpdateStatus,
}) => {
  if (!canManageTraining || !menu || typeof document === 'undefined') return null;

  return createPortal(
    <div
      data-row-status-menu="true"
      role="menu"
      aria-label="Update archive status"
      style={{
        top: `${menu.top}px`,
        left: `${menu.left}px`,
        transform: menu.openUpwards ? 'translateY(-100%)' : undefined,
      }}
      className="fixed z-50 w-48 rounded-xl bg-white border border-zinc-200 shadow-lg ring-1 ring-black/5 p-1.5"
    >
      <div className="px-2 py-1 text-[9px] font-mono font-bold uppercase tracking-wider text-zinc-400">
        Update Status
      </div>
      <div className="space-y-0.5 mt-0.5">
        {rowStatusOptions.map((opt) => {
          const isCurrent = menu.currentValue === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="menuitemradio"
              aria-checked={isCurrent}
              onClick={() => {
                const targetId = menu.uploadId;
                onDismiss();
                if (!isCurrent) {
                  onUpdateStatus(targetId, opt.value);
                }
              }}
              className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between gap-2 transition-colors ${
                isCurrent ? 'bg-zinc-100 text-black' : 'text-zinc-700 hover:bg-zinc-50 hover:text-black'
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
  );
};
