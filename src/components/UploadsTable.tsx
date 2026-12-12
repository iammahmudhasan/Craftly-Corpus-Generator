import React, { useEffect, useState, useCallback, useRef, useMemo, useDeferredValue } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase, supabaseUrl, formatBytes } from '../lib/supabase';
import {
  clearSelection,
  computePaginatedSerialMap,
  computeSequentialSerialMap,
  EMPTY_OVERSIGHT_SUMMARY,
  getVisibleSelectionStats,
  groupContributorsByRole,
  resolveArchiveDisplayInfo,
  SERVER_PAGE_SIZE,
  sortUploadsForDisplay,
  toggleSelectAllVisible,
  toggleSingleSelection,
  type ContributorSummary,
  type OversightSummary,
  type UploadSortOrder,
  type UploadViewScope,
} from '../lib/bulkDelete';
import {
  buildProfileMapFromContributors,
  readUploadsSnapshot,
  writeUploadsSnapshot,
  type UploadsCacheScope,
} from '../lib/uploadsCache';
import { emitContributorsLeaderboardSync } from '../lib/workspaceLeaderboard';
import { useAuditWorkbenchController } from '../features/uploads/useAuditWorkbenchController';
import { AuditWorkbenchPanel } from '../features/uploads/components/UploadsTable/AuditWorkbenchPanel';
import { TrainingGuideModal } from '../features/uploads/components/UploadsTable/TrainingGuideModal';
import {
  formatNetworkAwareError,
  runQueryWithRetry,
} from '../lib/networkRetry';
import {
  fetchEdgeContributorsDirectory,
  fetchMissingUploadProfilesMap,
  fetchOversightSummaryRpc,
} from '../features/uploads/uploadsData.service';
import {
  buildStatusFilterOptions,
  buildUploadDisplayMap,
  computeSerialByIdMap,
  computeVirtualWindowBounds,
} from '../features/uploads/uploadsDisplay.model';
import { useUploadsUiInteractions } from '../features/uploads/useUploadsUiInteractions';
import { UploadsHeaderBar } from '../features/uploads/components/UploadsTable/UploadsHeaderBar';
import { UploadsFilterBar } from '../features/uploads/components/UploadsTable/UploadsFilterBar';
import {
  RowStatusPopoverPortal,
  UploadsTableEmptyOrLoadingRow,
  UploadsTablePaginationFooter,
} from '../features/uploads/components/UploadsTable/UploadsTableExtras';
import { UserAvatar } from './UserAvatar';
import { useUploadsBulkController } from '../features/uploads/useUploadsBulkController';
import { useUploadsDownloadController } from '../features/uploads/useUploadsDownloadController';
import type { BulkActionToolbarLabels } from '../features/uploads/uploadsBulk.types';
import { UploadsBulkToolbar } from '../features/uploads/components/UploadsTable/UploadsBulkToolbar';
import {
  BulkProgressBanner,
  DownloadAllProgressBanner,
  PermanentDeleteModal,
  StatusAlertBanners,
} from '../features/uploads/components/UploadsTable/UploadsBulkBannersAndModal';
import type {
  CorpusUpload,
  TrainingStatus,
  UploadStatus,
  UserProfile,
} from '../types/database';
import {
  Trash2,
  ShieldCheck,
  Layers,
  BookOpen,
  Terminal,
} from 'lucide-react';

import {
  formatUploadTimestamp,
  ROW_OVERSCAN,
  ROW_STATUS_OPTIONS,
  VIRTUALIZE_THRESHOLD,
  type RowStatusChoice,
} from '../features/uploads/uploadRow.model';
import { drainRemainingSerialStorageAlignment } from '../features/uploads/uploadRow.service';
import { renderStatusOptionIcon } from '../features/uploads/components/UploadsTable/UploadStatusBadges';
import { UploadTableRow } from '../features/uploads/components/UploadsTable/UploadTableRow';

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


  const tableContainerRef = useRef<HTMLDivElement>(null);
  const contributorDropdownRef = useRef<HTMLDivElement>(null);
  const statusDropdownRef = useRef<HTMLDivElement>(null);
  const datasetDropdownRef = useRef<HTMLDivElement>(null);
  const measureRowRef = useRef<HTMLTableRowElement>(null);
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
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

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

  const fetchEdgeContributorsList = useCallback(
    () => fetchEdgeContributorsDirectory(accessTokenRef.current),
    []
  );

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

        const fetchOversightSummary = (): Promise<OversightSummary> =>
          fetchOversightSummaryRpc({
            effectiveViewScope,
            mineOnly,
            canManageTraining,
            activeContributorId,
            statusFilter,
            datasetFilter,
            trimmedSearch,
            matchingContributorIds,
            invokeSummaryRpc: (args) => supabase.rpc('get_corpus_oversight_summary', args),
          });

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
            const missingProfiles = await fetchMissingUploadProfilesMap(missingIds);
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
  const uploadDisplayById = useMemo(
    () =>
      buildUploadDisplayMap({
        uploads,
        filteredTotal: oversightSummary.filtered_total,
        currentPage,
        sortOrder,
        canManageTraining,
        currentUserId,
        profile,
        formatTimestamp: formatUploadTimestamp,
        computePaginatedMap: computePaginatedSerialMap,
        resolveArchiveInfo: resolveArchiveDisplayInfo,
      }),
    [uploads, oversightSummary.filtered_total, currentPage, sortOrder, canManageTraining, currentUserId, profile]
  );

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

  const statusFilterOptions = useMemo(
    () => buildStatusFilterOptions(canManageTraining, oversightSummary.status_counts),
    [canManageTraining, oversightSummary.status_counts]
  );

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

  const serialById = useMemo(
    () =>
      computeSerialByIdMap(
        filteredUploads,
        filteredTotal,
        currentPage,
        sortOrder,
        canManageTraining,
        computePaginatedSerialMap
      ),
    [filteredUploads, filteredTotal, currentPage, sortOrder, canManageTraining]
  );

  // Only aggregate contributor breakdown when the permanent delete confirmation dialog is open
  const {
    allVisibleSelected,
    allMatchingSelected,
    handleTableScroll,
    handleOpenRowStatusMenu,
    handleSwitchViewScope,
    handleToggleSelectCurrentPage,
    handleToggleSelectAllVisible,
    handleToggleRowSelection,
    handleClearSelection,
  } = useUploadsUiInteractions({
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
    getSelectionStats: getVisibleSelectionStats,
    clearSelectionSet: clearSelection,
    toggleAllVisible: toggleSelectAllVisible,
    toggleRowSelection: toggleSingleSelection,
    invokeMatchingIdsRpc: (args) => supabase.rpc('list_corpus_upload_ids', args),
  });

  const shouldVirtualize = filteredUploads.length > VIRTUALIZE_THRESHOLD;
  const rowHeight = measuredRowHeight > 30 ? measuredRowHeight : isAdmin ? 75 : 58;
  const visibleCapacity = Math.max(1, Math.ceil(viewportHeight / rowHeight));
  const { windowStartIndex, windowEndIndex, topSpacerHeight, bottomSpacerHeight } =
    computeVirtualWindowBounds({
      shouldVirtualize,
      totalRows: filteredUploads.length,
      scrollTop,
      rowHeight,
      visibleCapacity,
      overscan: ROW_OVERSCAN,
    });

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
  const mapTrainingOptimisticRow = useCallback(
    (u: CorpusUpload, trainingStatus: TrainingStatus, nowIso: string, mappedStatus: UploadStatus): CorpusUpload => ({
      ...u,
      training_status: trainingStatus,
      in_quality_queue:
                            trainingStatus === 'in_training' ? false : u.in_quality_queue,
      quality_status:
        trainingStatus === 'in_training' && u.in_quality_queue && u.quality_status === 'in_quality_check'
          ? 'quality_passed'
          : u.quality_status,
      quality_checked_at:
        trainingStatus === 'in_training' && u.in_quality_queue && u.quality_status === 'in_quality_check'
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
    }),
    []
  );

  const bulkCtrl = useUploadsBulkController({
    isAdmin,
    canManageTraining,
    userId: user?.id,
    selectedIds,
    setUploads,
    setSelectedIds,
    fetchUploads,
    onError: setErrorMessage,
    onSuccess: setDeleteSuccessMessage,
    drainSerialAlignment: drainRemainingSerialStorageAlignment,
    mapTrainingOptimisticRow,
  });
  const {
    pendingPermanentDeleteIds,
    setPendingPermanentDeleteIds,
    deleteProgress,
    bulkActionMode,
    isCancellingDelete,
    handleCancelBulkDelete,
    runTrashOrRestoreIds,
    runTrainingStatusIds,
    runQualityStatusIds,
    handleConfirmBulkDelete,
    handleSendSingleToQualityCheck,
    handleMarkSingleQualityPassed,
    handleMoveSingleQcToActive,
    handleSendSingleToTraining,
    handleMarkSingleCompleted,
    handleReturnSingleToActive,
  } = bulkCtrl;

  const formatDownloadFilename = useCallback(
    (corpusSeq: number | null, originalFilename: string) =>
      canManageTraining &&
      typeof corpusSeq === 'number' &&
      Number.isInteger(corpusSeq) &&
      corpusSeq > 0
        ? `corpus_${String(corpusSeq).padStart(6, '0')}.zip`
        : originalFilename,
    [canManageTraining]
  );

  const downloadCtrl = useUploadsDownloadController({
    isAdmin,
    userId: user?.id,
    canManageTraining,
    filteredTotal,
    currentPage,
    uploads,
    effectiveViewScope,
    adminFilterMineOnly,
    contributorFilter,
    statusFilter,
    datasetFilter,
    deferredSearchQuery,
    searchQuery,
    matchingContributorIds,
    sortArchives: sortUploadsForDisplay,
    computeArchiveSerialMap: computeSequentialSerialMap,
    formatDownloadFilename,
    fetchUploads,
    onError: setErrorMessage,
  });
  const {
    downloadingId,
    downloadAllProgress,
    handleDownloadRow,
    handleCancelDownloadAll,
    handleDownloadAll,
    handleUpdateStatus,
  } = downloadCtrl;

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
      return [{ label: 'Selected archives across pages', count: pendingPermanentDeleteIds.length }];
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [pendingPermanentDeleteIds, uploads, uploadDisplayById]);

  const workbench = useAuditWorkbenchController({
    canManageTraining,
    effectiveViewScope,
    qualityCheckCount,
    selectedContributorLabel: selectedContributor?.full_name || selectedContributor?.email || null,
    onError: setErrorMessage,
    onSuccess: setDeleteSuccessMessage,
  });

  const {
    handleMoveSingleToTrash,
    handleRestoreSingle,
    handleDeleteForeverSingle,
  } = bulkCtrl;

  const bulkToolbarLabels: BulkActionToolbarLabels = useMemo(
    () => ({
      moveToTrashLabel: 'Move to Trash',
      formatRestoreLabel: (count: number) => `Restore (${count})`,
      deletePermanentlyLabel: 'Delete Permanently',
      sendToTrainingLabel: 'Send to Training',
      markCompletedLabel: 'Mark Completed',
      returnToActiveLabel: 'Return to Active',
      sendToQualityCheckLabel: 'Send to Quality Check',
      markQualityPassedLabel: 'Mark Quality Passed',
      moveToActiveLabel: 'Move to Active',
    }),
    []
  );

  return (
    <div className="w-full bg-white border border-zinc-200 rounded-xl p-5 sm:p-6 shadow-sm">
      {/* Top Header & Dedicated Filter Toolbar */}
      <div className="mb-5 pb-4 border-b border-zinc-200 space-y-4">
        <UploadsHeaderBar
          effectiveViewScope={effectiveViewScope}
          canManageTraining={canManageTraining}
          filteredTotal={filteredTotal}
          loading={loading}
          isRefreshing={isRefreshing}
          downloadAllProgress={downloadAllProgress}
          onManualRefresh={handleManualRefresh}
          onCancelDownloadAll={handleCancelDownloadAll}
          onDownloadAll={() => void handleDownloadAll()}
          scopeTabsSlot={
            isAdmin ? (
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
                    effectiveViewScope === 'active' ? 'bg-black text-white shadow-xs' : 'text-zinc-600 hover:text-black'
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
                        effectiveViewScope === 'quality_check' ? 'bg-black text-white shadow-xs' : 'text-zinc-600 hover:text-black'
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
                        effectiveViewScope === 'training' ? 'bg-black text-white shadow-xs' : 'text-zinc-600 hover:text-black'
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
                    effectiveViewScope === 'trash' ? 'bg-black text-white shadow-xs' : 'text-zinc-600 hover:text-black'
                  }`}
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Trash ({trashedCount})</span>
                </button>
              </div>
            ) : null
          }
        />
        <UploadsFilterBar
          searchQuery={searchQuery}
          onSearchChange={(next) => {
            setSearchQuery(next);
            setCurrentPage(0);
            setMatchingSelectionHint(null);
          }}
          isAdmin={isAdmin}
          adminFilterMineOnly={adminFilterMineOnly}
          contributors={contributors}
          contributorFilter={contributorFilter}
          selectedContributor={selectedContributor}
          contributorSections={contributorSections}
          isContributorMenuOpen={isContributorMenuOpen}
          contributorDropdownRef={contributorDropdownRef}
          onToggleContributorMenu={() => {
            const willOpen = !isContributorMenuOpen;
            setIsContributorMenuOpen(willOpen);
            if (willOpen) void refreshContributorsDirectory(false);
          }}
          onSelectContributor={(id) => {
            setContributorFilter(id);
            setCurrentPage(0);
            setMatchingSelectionHint(null);
            setIsContributorMenuOpen(false);
          }}
          sortOrder={sortOrder}
          onToggleSortOrder={() => {
            setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'));
            setCurrentPage(0);
            setMatchingSelectionHint(null);
          }}
          statusFilter={statusFilter}
          statusFilterOptions={statusFilterOptions}
          selectedStatusOption={selectedStatusOption}
          isStatusMenuOpen={isStatusMenuOpen}
          statusDropdownRef={statusDropdownRef}
          onToggleStatusMenu={() => setIsStatusMenuOpen((open) => !open)}
          onSelectStatusFilter={(val) => {
            setStatusFilter(val);
            setCurrentPage(0);
            setMatchingSelectionHint(null);
            setIsStatusMenuOpen(false);
          }}
          uniqueDatasets={uniqueDatasets}
          datasetFilter={datasetFilter}
          isDatasetMenuOpen={isDatasetMenuOpen}
          datasetDropdownRef={datasetDropdownRef}
          onToggleDatasetMenu={() => setIsDatasetMenuOpen((open) => !open)}
          onSelectDatasetFilter={(ds) => {
            setDatasetFilter(ds);
            setCurrentPage(0);
            setMatchingSelectionHint(null);
            setIsDatasetMenuOpen(false);
          }}
          renderStatusOptionIcon={renderStatusOptionIcon}
          renderSelectedContributorAvatar={(selectedContributor) => (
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
          )}
          renderContributorOptionAvatar={(c, display) => (
            <UserAvatar
              name={display}
              avatarUrl={c.avatar_url}
              size="sm"
              className="ring-1 ring-black/5"
            />
          )}
        />
      </div>
      {/* Bulk download progress bar */}
      {downloadAllProgress && (
        <DownloadAllProgressBanner
          done={downloadAllProgress.done}
          total={downloadAllProgress.total}
        />
      )}

      {/* Admin-Only Audit Reference ZIP + Agent Key & One-Click Copy Prompt Workbench */}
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
            onClick={() => workbench.setShowTrainingGuideModal(true)}
            className="inline-flex items-center gap-1.5 h-7 px-3 rounded-lg bg-black hover:bg-zinc-800 text-white text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3 h-3 text-white" />
            <span>Training API / Notebook Guide</span>
          </button>
        </div>
      )}

      {/* Bulk Selection & Delete Action Bar (Admin only; kept mounted when uploads exist for zero vertical shift) */}
      {isAdmin && (uploads.length > 0 || filteredUploads.length > 0 || selectedIds.size > 0) && (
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
          onToggleSelectAllVisible={() => void handleToggleSelectAllVisible()}
          onClearSelection={handleClearSelection}
          onBulkRestore={() => void runTrashOrRestoreIds(Array.from(selectedIds), false)}
          onOpenPermanentDeleteModal={() => setPendingPermanentDeleteIds(Array.from(selectedIds))}
          onBulkTrash={() => void runTrashOrRestoreIds(Array.from(selectedIds), true)}
          onBulkTrainingStatus={(next) => void runTrainingStatusIds(Array.from(selectedIds), next)}
          onBulkQualityStatus={(opts) => void runQualityStatusIds(Array.from(selectedIds), opts)}
        />
      )}

      {deleteProgress && (
        <BulkProgressBanner
          deleteProgress={deleteProgress}
          bulkActionMode={bulkActionMode}
          isCancellingDelete={isCancellingDelete}
          onCancelBulkDelete={handleCancelBulkDelete}
        />
      )}

      <StatusAlertBanners
        deleteSuccessMessage={deleteSuccessMessage}
        errorMessage={errorMessage}
        isRefreshing={isRefreshing}
        onDismissSuccess={() => setDeleteSuccessMessage(null)}
        onManualRefresh={handleManualRefresh}
        onDismissError={() => setErrorMessage(null)}
      />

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
            {(loading && uploads.length === 0) || filteredUploads.length === 0 ? (
              <UploadsTableEmptyOrLoadingRow
                loading={loading && uploads.length === 0}
                colSpan={isAdmin && !adminFilterMineOnly ? 8 : isAdmin ? 7 : 6}
                isAdmin={isAdmin}
                hasSecondaryFilters={hasSecondaryFilters}
                effectiveViewScope={effectiveViewScope}
                canManageTraining={canManageTraining}
                onResetFilters={() => {
                  setSearchQuery('');
                  setContributorFilter('all');
                  setStatusFilter('all');
                  setDatasetFilter('all');
                  setCurrentPage(0);
                  setMatchingSelectionHint(null);
                }}
              />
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
      <UploadsTablePaginationFooter
        filteredTotal={filteredTotal}
        currentPage={currentPage}
        totalPages={totalPages}
        isRefreshing={isRefreshing}
        onGoToPage={(nextPage) => {
          setCurrentPage(nextPage);
          if (tableContainerRef.current) tableContainerRef.current.scrollTop = 0;
          setScrollTop(0);
        }}
      />

      <RowStatusPopoverPortal
        canManageTraining={canManageTraining}
        menu={openRowStatusMenu}
        rowStatusOptions={ROW_STATUS_OPTIONS}
        renderStatusOptionIcon={renderStatusOptionIcon}
        onDismiss={() => setOpenRowStatusMenu(null)}
        onUpdateStatus={(targetId, nextVal) => void handleUpdateStatus(targetId, nextVal)}
      />

      {/* Admin-Only Training Queue API / Notebook Guide Modal */}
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

      {/* Destructive Permanent Delete Confirmation Modal (Admin only) */}
      {isAdmin && pendingPermanentDeleteIds && pendingPermanentDeleteIds.length > 0 && (
        <PermanentDeleteModal
          pendingPermanentDeleteIds={pendingPermanentDeleteIds}
          selectedContributorBreakdown={selectedContributorBreakdown}
          onCancel={() => setPendingPermanentDeleteIds(null)}
          onConfirm={() => void handleConfirmBulkDelete()}
        />
      )}
    </div>
  );
});
