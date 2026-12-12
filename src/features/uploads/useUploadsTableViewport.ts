import { useEffect, useMemo, useRef, useState } from 'react';
import {
  clearSelection,
  toggleSelectAllVisible,
  toggleSingleSelection,
  getVisibleSelectionStats,
  type UploadSortOrder,
  type UploadViewScope,
} from '../../lib/bulkDelete';
import { supabase } from '../../lib/supabase';
import type { CorpusUpload } from '../../types/database';
import { ROW_OVERSCAN, VIRTUALIZE_THRESHOLD, type RowStatusChoice } from './uploadRow.model';
import { computeVirtualWindowBounds } from './uploadsDisplay.model';
import { useUploadsUiInteractions } from './useUploadsUiInteractions';

/**
 * Coordinate dropdown/menu refs, virtual windowing, and table selection interactions.
 */
export function useUploadsTableViewport(params: {
  uploads: CorpusUpload[];
  filteredTotal: number;
  selectedIds: Set<string>;
  setSelectedIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  isSelectingAllMatching: boolean;
  setIsSelectingAllMatching: React.Dispatch<React.SetStateAction<boolean>>;
  setMatchingSelectionHint: React.Dispatch<React.SetStateAction<string | null>>;
  setErrorMessage: React.Dispatch<React.SetStateAction<string | null>>;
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
  setCurrentPage: React.Dispatch<React.SetStateAction<number>>;
  setViewScope: React.Dispatch<React.SetStateAction<UploadViewScope>>;
}) {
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
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(500);
  const [measuredRowHeight, setMeasuredRowHeight] = useState(58);

  const tableContainerRef = useRef<HTMLDivElement>(null);
  const contributorDropdownRef = useRef<HTMLDivElement>(null);
  const statusDropdownRef = useRef<HTMLDivElement>(null);
  const datasetDropdownRef = useRef<HTMLDivElement>(null);
  const measureRowRef = useRef<HTMLTableRowElement>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement>(null);
  const scrollRafRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (scrollRafRef.current !== null) window.cancelAnimationFrame(scrollRafRef.current);
    },
    []
  );

  const uiCtrl = useUploadsUiInteractions({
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
    filteredUploads: params.uploads,
    filteredTotal: params.filteredTotal,
    selectedIds: params.selectedIds,
    setSelectedIds: params.setSelectedIds,
    isSelectingAllMatching: params.isSelectingAllMatching,
    setIsSelectingAllMatching: params.setIsSelectingAllMatching,
    setMatchingSelectionHint: params.setMatchingSelectionHint,
    setErrorMessage: params.setErrorMessage,
    isAdmin: params.isAdmin,
    canManageTraining: params.canManageTraining,
    adminFilterMineOnly: params.adminFilterMineOnly,
    effectiveViewScope: params.effectiveViewScope,
    contributorFilter: params.contributorFilter,
    statusFilter: params.statusFilter,
    datasetFilter: params.datasetFilter,
    deferredSearchQuery: params.deferredSearchQuery,
    matchingContributorIds: params.matchingContributorIds,
    sortOrder: params.sortOrder,
    currentPage: params.currentPage,
    setCurrentPage: params.setCurrentPage,
    setViewScope: params.setViewScope,
    getSelectionStats: getVisibleSelectionStats,
    clearSelectionSet: clearSelection,
    toggleAllVisible: toggleSelectAllVisible,
    toggleRowSelection: toggleSingleSelection,
    invokeMatchingIdsRpc: (args) => supabase.rpc('list_corpus_upload_ids', args),
  });

  const shouldVirtualize = params.uploads.length > VIRTUALIZE_THRESHOLD;
  const rowHeight = measuredRowHeight > 30 ? measuredRowHeight : params.isAdmin ? 75 : 58;
  const { windowStartIndex, windowEndIndex, topSpacerHeight, bottomSpacerHeight } =
    computeVirtualWindowBounds({
      shouldVirtualize,
      totalRows: params.uploads.length,
      scrollTop,
      rowHeight,
      visibleCapacity: Math.max(1, Math.ceil(viewportHeight / rowHeight)),
      overscan: ROW_OVERSCAN,
    });
  const renderedUploads = useMemo(
    () =>
      shouldVirtualize
        ? params.uploads.slice(windowStartIndex, windowEndIndex)
        : params.uploads,
    [shouldVirtualize, params.uploads, windowStartIndex, windowEndIndex]
  );

  useEffect(() => {
    const firstRow = measureRowRef.current;
    if (!firstRow) return;
    const h = Math.round(firstRow.getBoundingClientRect().height);
    if (h > 30 && Math.abs(h - measuredRowHeight) >= 2) setMeasuredRowHeight(h);
  }, [params.isAdmin, params.adminFilterMineOnly, renderedUploads.length, measuredRowHeight]);

  return {
    isContributorMenuOpen,
    setIsContributorMenuOpen,
    isStatusMenuOpen,
    setIsStatusMenuOpen,
    isDatasetMenuOpen,
    setIsDatasetMenuOpen,
    openRowStatusMenu,
    setOpenRowStatusMenu,
    setScrollTop,
    tableContainerRef,
    contributorDropdownRef,
    statusDropdownRef,
    datasetDropdownRef,
    measureRowRef,
    selectAllCheckboxRef,
    renderedUploads,
    topSpacerHeight,
    bottomSpacerHeight,
    ...uiCtrl,
  };
}
