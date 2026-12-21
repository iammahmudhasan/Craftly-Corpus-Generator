import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  EMPTY_OVERSIGHT_SUMMARY,
  SERVER_PAGE_SIZE,
  type ContributorSummary,
  type OversightSummary,
  type UploadSortOrder,
  type UploadViewScope,
} from '../../lib/bulkDelete';
import { formatNetworkAwareError } from '../../lib/networkRetry';
import {
  buildProfileMapFromContributors,
  readUploadsSnapshot,
  writeUploadsSnapshot,
  type UploadsCacheScope,
} from '../../lib/uploadsCache';
import { emitContributorsLeaderboardSync } from '../../lib/workspaceLeaderboard';
import type { CorpusUpload, UserProfile } from '../../types/database';
import { drainRemainingSerialStorageAlignment } from './uploadRow.service';
import { subscribeCorpusUploadsChanges, fetchEdgeContributorsDirectory, fetchUploadsOverviewBundle } from './uploadsData.service';
import {
  applyProfileUpdatesToContributors,
  applyProfileUpdatesToUploads,
  computeMatchingContributorIds,
  enrichUploadsWithProfiles,
  hasDriftedSerialPath,
  isDefaultUploadsLanding,
  resolveClampedPageIndex,
  resolveInitialUploadsSnapshot,
} from './uploadsDerived.model';

/**
 * Manage corpus uploads pagination, SWR snapshot caching, oversight filters, and realtime sync.
 */
export function useUploadsDataController(params: {
  currentUserId: string | null;
  userEmail: string | null;
  profile: UserProfile | null | undefined;
  accessToken: string | null;
  isResolvingProfile: boolean;
  isAdmin: boolean;
  canManageTraining: boolean;
  adminFilterMineOnly: boolean;
  refreshTrigger: number;
}) {
  const {
    currentUserId,
    userEmail,
    profile,
    accessToken,
    isResolvingProfile,
    isAdmin,
    canManageTraining,
    adminFilterMineOnly,
    refreshTrigger,
  } = params;

  const cacheScope: UploadsCacheScope = canManageTraining ? 'admin_all' : 'mine';
  const initialCacheRef = useRef<ReturnType<typeof resolveInitialUploadsSnapshot> | null>(null);
  if (initialCacheRef.current === null) {
    initialCacheRef.current = resolveInitialUploadsSnapshot(
      currentUserId,
      isResolvingProfile,
      cacheScope,
      isAdmin
    );
  }

  const [uploads, setUploads] = useState<CorpusUpload[]>(
    () => initialCacheRef.current?.snapshot?.uploads ?? []
  );
  const [oversightSummary, setOversightSummary] = useState<OversightSummary>(
    () => initialCacheRef.current?.snapshot?.summary ?? EMPTY_OVERSIGHT_SUMMARY
  );
  const [contributors, setContributors] = useState<ContributorSummary[]>(
    () => initialCacheRef.current?.snapshot?.contributors ?? []
  );
  const [currentPage, setCurrentPage] = useState(0);
  const [isSelectingAllMatching, setIsSelectingAllMatching] = useState(false);
  const [matchingSelectionHint, setMatchingSelectionHint] = useState<string | null>(null);
  const [loading, setLoading] = useState(() => !initialCacheRef.current?.snapshot);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [deleteSuccessMessage, setDeleteSuccessMessage] = useState<string | null>(null);

  const [viewScope, setViewScope] = useState<UploadViewScope>('active');
  const [sortOrder, setSortOrder] = useState<UploadSortOrder>('desc');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [contributorFilter, setContributorFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [datasetFilter, setDatasetFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  const hydratedCacheKeyRef = useRef<string | null>(
    initialCacheRef.current?.snapshot ? initialCacheRef.current.key : null
  );
  const uploadsCountRef = useRef<number>(initialCacheRef.current?.snapshot?.uploads.length ?? 0);
  uploadsCountRef.current = uploads.length;
  const contributorsRef = useRef<ContributorSummary[]>(
    initialCacheRef.current?.snapshot?.contributors ?? []
  );
  contributorsRef.current = contributors;
  const contributorsLoadedRef = useRef(false);
  const lastContributorsRefreshAtRef = useRef(0);
  const isRefreshingContributorsRef = useRef(false);
  const fetchSeqRef = useRef(0);
  const accessTokenRef = useRef<string | null>(accessToken);
  accessTokenRef.current = accessToken;
  const autoAlignCheckedRef = useRef<string | null>(null);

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

  const matchingContributorIds = useMemo(
    () => computeMatchingContributorIds(deferredSearchQuery, canManageTraining, contributors),
    [deferredSearchQuery, canManageTraining, contributors]
  );

  useEffect(() => {
    if (!currentUserId || !profile) return;
    setContributors((prev) =>
      applyProfileUpdatesToContributors(
        prev,
        currentUserId,
        profile.full_name ?? null,
        profile.avatar_url ?? null
      )
    );
    setUploads((prev) => applyProfileUpdatesToUploads(prev, currentUserId, profile, userEmail));
  }, [currentUserId, profile?.full_name, profile?.avatar_url, profile?.role, userEmail]);

  const refreshContributorsDirectory = useCallback(
    async (force = false) => {
      if (!isAdmin || adminFilterMineOnly || isRefreshingContributorsRef.current) return;
      if (!force && Date.now() - lastContributorsRefreshAtRef.current < 5000) return;

      isRefreshingContributorsRef.current = true;
      try {
        const list = await fetchEdgeContributorsDirectory(accessTokenRef.current);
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
    [isAdmin, adminFilterMineOnly]
  );

  const fetchUploadsCore = useCallback(
    async (forceContributors = false) => {
      if (!currentUserId || isResolvingProfile) return;

      const requestSeq = ++fetchSeqRef.current;
      const activeScope: UploadsCacheScope = isAdmin && !adminFilterMineOnly ? 'admin_all' : 'mine';
      if (uploadsCountRef.current === 0) setLoading(true);
      setIsRefreshing(true);
      setErrorMessage(null);

      try {
        const trimmedSearch = deferredSearchQuery.trim();
        const shouldFetchContributors =
          Boolean(isAdmin && !adminFilterMineOnly) &&
          (forceContributors || !contributorsLoadedRef.current || contributorsRef.current.length === 0);

        const { uploadRows, summaryData, contributorResult, missingProfiles } =
          await fetchUploadsOverviewBundle({
            effectiveViewScope,
            mineOnly: !isAdmin || adminFilterMineOnly,
            canManageTraining,
            activeContributorId:
              canManageTraining && contributorFilter !== 'all' ? contributorFilter : null,
            statusFilter,
            datasetFilter,
            trimmedSearch,
            matchingContributorIds,
            sortOrder,
            currentPage,
            pageSize: SERVER_PAGE_SIZE,
            isAdmin,
            adminFilterMineOnly,
            shouldFetchContributors,
            cachedContributors: contributorsRef.current,
            tokenHint: accessTokenRef.current,
            onContributorsLoaded: () => {
              lastContributorsRefreshAtRef.current = Date.now();
            },
          });

        if (requestSeq !== fetchSeqRef.current) return;

        const nextClampedPage = resolveClampedPageIndex(
          currentPage,
          summaryData.filtered_total,
          SERVER_PAGE_SIZE
        );
        if (nextClampedPage !== currentPage) setCurrentPage(nextClampedPage);

        const isDefaultLanding = isDefaultUploadsLanding({
          currentPage,
          effectiveViewScope,
          sortOrder,
          contributorFilter,
          statusFilter,
          datasetFilter,
          trimmedSearch,
        });

        setOversightSummary(summaryData);

        if (isAdmin && !adminFilterMineOnly) {
          const { profileMap, list: nextContributors } = contributorResult;
          if (contributorResult.loadedFromEdge) contributorsLoadedRef.current = true;
          const enriched = enrichUploadsWithProfiles(uploadRows, profileMap, missingProfiles);
          if (contributorResult.fetched) {
            setContributors(nextContributors);
            emitContributorsLeaderboardSync(nextContributors);
          }
          setUploads(enriched);
          if (isDefaultLanding) {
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
          if (isDefaultLanding) {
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
    ]
  );

  // Long-running bulk actions call fetchUploads when they finish; always run the latest
  // fetch so a stale closure cannot overwrite rows for filters the admin has since changed.
  const fetchUploadsCoreRef = useRef(fetchUploadsCore);
  useEffect(() => {
    fetchUploadsCoreRef.current = fetchUploadsCore;
  }, [fetchUploadsCore]);
  const fetchUploads = useCallback(() => fetchUploadsCoreRef.current(false), []);
  const handleManualRefresh = useCallback(() => {
    void fetchUploadsCore(true);
  }, [fetchUploadsCore]);

  useEffect(() => {
    if (!canManageTraining || loading || effectiveViewScope !== 'active' || uploads.length === 0) return;
    const token = accessTokenRef.current;
    if (!token || autoAlignCheckedRef.current === currentUserId || !hasDriftedSerialPath(uploads)) return;
    autoAlignCheckedRef.current = currentUserId || 'admin';
    void drainRemainingSerialStorageAlignment(token).then(() => fetchUploadsCore(true));
  }, [canManageTraining, currentUserId, effectiveViewScope, fetchUploadsCore, loading, uploads]);

  useEffect(() => {
    void fetchUploadsCore(false);
    return subscribeCorpusUploadsChanges({
      scope: canManageTraining ? 'all' : 'mine',
      onUploadsChanged: () => void fetchUploadsCore(true),
      onProfilesChanged: () => void refreshContributorsDirectory(true),
    });
  }, [canManageTraining, fetchUploadsCore, refreshContributorsDirectory, refreshTrigger]);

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

  return {
    uploads,
    setUploads,
    oversightSummary,
    contributors,
    currentPage,
    setCurrentPage,
    isSelectingAllMatching,
    setIsSelectingAllMatching,
    matchingSelectionHint,
    setMatchingSelectionHint,
    loading,
    isRefreshing,
    errorMessage,
    setErrorMessage,
    deleteSuccessMessage,
    setDeleteSuccessMessage,
    setViewScope,
    effectiveViewScope,
    sortOrder,
    setSortOrder,
    searchQuery,
    setSearchQuery,
    deferredSearchQuery,
    contributorFilter,
    setContributorFilter,
    statusFilter,
    setStatusFilter,
    datasetFilter,
    setDatasetFilter,
    selectedIds,
    setSelectedIds,
    matchingContributorIds,
    refreshContributorsDirectory,
    fetchUploads,
    handleManualRefresh,
  };
}
