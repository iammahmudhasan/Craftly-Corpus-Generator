import { useCallback, useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import {
  MAX_BULK_SELECT_MATCHING,
  type clearSelection,
  type getVisibleSelectionStats,
  type toggleSelectAllVisible,
  type toggleSingleSelection,
  type UploadSortOrder,
  type UploadViewScope,
} from '../../lib/bulkDelete';
import type { CorpusUpload } from '../../types/database';
import { fetchAllMatchingUploadIdsRpc } from './uploadsData.service';

export type RowStatusChoice = 'queued' | 'in_training' | 'completed' | 'failed';

export interface RowStatusMenuState {
  uploadId: string;
  currentValue: RowStatusChoice;
  top: number;
  left: number;
  openUpwards: boolean;
}

export interface UseUploadsUiInteractionsParams {
  tableContainerRef: MutableRefObject<HTMLDivElement | null>;
  contributorDropdownRef: MutableRefObject<HTMLDivElement | null>;
  statusDropdownRef: MutableRefObject<HTMLDivElement | null>;
  datasetDropdownRef: MutableRefObject<HTMLDivElement | null>;
  selectAllCheckboxRef: MutableRefObject<HTMLInputElement | null>;
  scrollRafRef: MutableRefObject<number | null>;
  openRowStatusMenu: RowStatusMenuState | null;
  setOpenRowStatusMenu: Dispatch<SetStateAction<RowStatusMenuState | null>>;
  isContributorMenuOpen: boolean;
  setIsContributorMenuOpen: Dispatch<SetStateAction<boolean>>;
  isStatusMenuOpen: boolean;
  setIsStatusMenuOpen: Dispatch<SetStateAction<boolean>>;
  isDatasetMenuOpen: boolean;
  setIsDatasetMenuOpen: Dispatch<SetStateAction<boolean>>;
  setScrollTop: Dispatch<SetStateAction<number>>;
  setViewportHeight: Dispatch<SetStateAction<number>>;
  filteredUploads: CorpusUpload[];
  filteredTotal: number;
  selectedIds: Set<string>;
  setSelectedIds: Dispatch<SetStateAction<Set<string>>>;
  isSelectingAllMatching: boolean;
  setIsSelectingAllMatching: Dispatch<SetStateAction<boolean>>;
  setMatchingSelectionHint: Dispatch<SetStateAction<string | null>>;
  setErrorMessage: Dispatch<SetStateAction<string | null>>;
  isAdmin: boolean;
  canManageTraining: boolean;
  adminFilterMineOnly: boolean;
  effectiveViewScope: UploadViewScope;
  contributorFilter: string;
  statusFilter: string;
  datasetFilter: string;
  deferredSearchQuery: string;
  matchingContributorIds: string[] | null;
  sortOrder: UploadSortOrder;
  currentPage: number;
  setCurrentPage: Dispatch<SetStateAction<number>>;
  setViewScope: Dispatch<SetStateAction<UploadViewScope>>;
  getSelectionStats: typeof getVisibleSelectionStats;
  clearSelectionSet: typeof clearSelection;
  toggleAllVisible: typeof toggleSelectAllVisible;
  toggleRowSelection: typeof toggleSingleSelection;
  invokeMatchingIdsRpc: (args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
}

export function useUploadsUiInteractions(params: UseUploadsUiInteractionsParams) {
  const {
    getSelectionStats,
    clearSelectionSet,
    toggleAllVisible,
    toggleRowSelection,
    invokeMatchingIdsRpc,
    tableContainerRef,
    contributorDropdownRef,
    statusDropdownRef,
    datasetDropdownRef,
    selectAllCheckboxRef,
    scrollRafRef,
    openRowStatusMenu,
    setOpenRowStatusMenu,
    isContributorMenuOpen,
    setIsContributorMenuOpen,
    isStatusMenuOpen,
    setIsStatusMenuOpen,
    isDatasetMenuOpen,
    setIsDatasetMenuOpen,
    setScrollTop,
    setViewportHeight,
    filteredUploads,
    filteredTotal,
    selectedIds,
    setSelectedIds,
    isSelectingAllMatching,
    setIsSelectingAllMatching,
    setMatchingSelectionHint,
    setErrorMessage,
    isAdmin,
    canManageTraining,
    adminFilterMineOnly,
    effectiveViewScope,
    contributorFilter,
    statusFilter,
    datasetFilter,
    deferredSearchQuery,
    matchingContributorIds,
    sortOrder,
    currentPage,
    setCurrentPage,
    setViewScope,
  } = params;

  const handleTableScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      setOpenRowStatusMenu(null);
      const el = e.currentTarget;
      if (scrollRafRef.current !== null) return;
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null;
        setScrollTop(el.scrollTop);
      });
    },
    [scrollRafRef, setOpenRowStatusMenu, setScrollTop]
  );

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
      if (event.key === 'Escape') setOpenRowStatusMenu(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openRowStatusMenu, setOpenRowStatusMenu]);

  useEffect(() => {
    if (!isContributorMenuOpen && !isStatusMenuOpen && !isDatasetMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (isContributorMenuOpen && contributorDropdownRef.current && !contributorDropdownRef.current.contains(target)) {
        setIsContributorMenuOpen(false);
      }
      if (isStatusMenuOpen && statusDropdownRef.current && !statusDropdownRef.current.contains(target)) {
        setIsStatusMenuOpen(false);
      }
      if (isDatasetMenuOpen && datasetDropdownRef.current && !datasetDropdownRef.current.contains(target)) {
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
  }, [
    isContributorMenuOpen,
    isStatusMenuOpen,
    isDatasetMenuOpen,
    contributorDropdownRef,
    statusDropdownRef,
    datasetDropdownRef,
    setIsContributorMenuOpen,
    setIsStatusMenuOpen,
    setIsDatasetMenuOpen,
  ]);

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
  }, [tableContainerRef, setViewportHeight]);

  useEffect(() => {
    if (tableContainerRef.current) {
      tableContainerRef.current.scrollTop = 0;
    }
    setScrollTop(0);
  }, [
    tableContainerRef,
    setScrollTop,
    deferredSearchQuery,
    contributorFilter,
    statusFilter,
    datasetFilter,
    adminFilterMineOnly,
    sortOrder,
    currentPage,
  ]);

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
    [setOpenRowStatusMenu]
  );

  const visibleIds = filteredUploads.map((u) => u.id);
  const { visibleSelectedCount, allVisibleSelected } = getSelectionStats(
    selectedIds,
    visibleIds
  );
  const maxSelectableCount = Math.min(filteredTotal, MAX_BULK_SELECT_MATCHING);
  const allMatchingSelected =
    filteredTotal > 0 &&
    (filteredTotal <= visibleIds.length
      ? allVisibleSelected
      : allVisibleSelected && selectedIds.size >= maxSelectableCount);

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = visibleSelectedCount > 0 && !allVisibleSelected;
    }
  }, [selectAllCheckboxRef, visibleSelectedCount, allVisibleSelected]);

  const handleSwitchViewScope = useCallback(
    (nextScope: UploadViewScope) => {
      if (!isAdmin) return;
      if ((nextScope === 'training' || nextScope === 'quality_check') && !canManageTraining) return;
      setOpenRowStatusMenu(null);
      if (tableContainerRef.current) tableContainerRef.current.scrollTop = 0;
      setScrollTop(0);
      setCurrentPage(0);
      setMatchingSelectionHint(null);
      setViewScope(nextScope);
      setSelectedIds(new Set());
    },
    [isAdmin, canManageTraining, setOpenRowStatusMenu, tableContainerRef, setScrollTop, setCurrentPage, setMatchingSelectionHint, setViewScope, setSelectedIds]
  );

  const handleToggleSelectCurrentPage = useCallback(() => {
    setMatchingSelectionHint(null);
    setSelectedIds((prev) => toggleAllVisible(prev, visibleIds));
  }, [visibleIds, setMatchingSelectionHint, setSelectedIds, toggleAllVisible]);

  const handleToggleSelectAllVisible = useCallback(async () => {
    if (filteredTotal <= 0 || isSelectingAllMatching) return;
    if (filteredTotal <= visibleIds.length) {
      setMatchingSelectionHint(null);
      setSelectedIds((prev) => toggleAllVisible(prev, visibleIds));
      return;
    }
    if (allMatchingSelected) {
      setMatchingSelectionHint(null);
      setSelectedIds(new Set());
      return;
    }
    if (filteredTotal > MAX_BULK_SELECT_MATCHING) {
      setSelectedIds((prev) => toggleAllVisible(prev, visibleIds));
      setMatchingSelectionHint(
        `Toggled this page (${visibleIds.length}). Select All across pages is capped at ${MAX_BULK_SELECT_MATCHING.toLocaleString()} — narrow filters first.`
      );
      return;
    }

    setIsSelectingAllMatching(true);
    setMatchingSelectionHint(null);
    setErrorMessage(null);
    try {
      const allIds = await fetchAllMatchingUploadIdsRpc({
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
        invokeMatchingIdsRpc,
      });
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
    setIsSelectingAllMatching,
    setMatchingSelectionHint,
    setErrorMessage,
    setSelectedIds,
    toggleAllVisible,
    invokeMatchingIdsRpc,
  ]);

  const handleToggleRowSelection = useCallback(
    (id: string) => {
      setSelectedIds((prev) => toggleRowSelection(prev, id));
    },
    [setSelectedIds, toggleRowSelection]
  );

  const handleClearSelection = useCallback(() => {
    setSelectedIds((prev) => clearSelectionSet(prev));
  }, [setSelectedIds, clearSelectionSet]);

  return {
    allVisibleSelected,
    allMatchingSelected,
    handleTableScroll,
    handleOpenRowStatusMenu,
    handleSwitchViewScope,
    handleToggleSelectCurrentPage,
    handleToggleSelectAllVisible,
    handleToggleRowSelection,
    handleClearSelection,
  };
}
