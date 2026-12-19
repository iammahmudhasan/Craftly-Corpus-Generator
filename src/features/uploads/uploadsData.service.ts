import { warmAvatarCacheList } from '../../lib/avatarCache';
import {
  EMPTY_OVERSIGHT_SUMMARY,
  MAX_BULK_SELECT_MATCHING,
  type ContributorSummary,
  type OversightSummary,
  type UploadSortOrder,
  type UploadViewScope,
} from '../../lib/bulkDelete';
import { fetchWithNetworkRetry, runQueryWithRetry } from '../../lib/networkRetry';
import { supabase, supabaseUrl } from '../../lib/supabase';
import { buildProfileMapFromContributors } from '../../lib/uploadsCache';
import type { CorpusUpload, UserProfile } from '../../types/database';
import { uniqueRealtimeChannelName } from '../../lib/realtimeChannel';

export async function fetchEdgeContributorsDirectory(
  tokenHint: string | null
): Promise<ContributorSummary[] | null> {
  if (!supabaseUrl) return null;
  let accessToken = tokenHint;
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
    { retries: 1, retryDelaysMs: [500], timeoutMs: 20_000 }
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
        { retries: 1, retryDelaysMs: [500], timeoutMs: 20_000 }
      );
    }
  }

  if (!res.ok) return null;

  const payload = (await res.json()) as { contributors?: ContributorSummary[] };
  const list = Array.isArray(payload.contributors) ? payload.contributors : [];
  warmAvatarCacheList(list.map((c) => c.avatar_url));
  return list;
}

export async function fetchOversightSummaryRpc(params: {
  effectiveViewScope: UploadViewScope;
  mineOnly: boolean;
  canManageTraining: boolean;
  activeContributorId: string | null;
  statusFilter: string;
  datasetFilter: string;
  trimmedSearch: string;
  matchingContributorIds: string[] | null;
  invokeSummaryRpc: (args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
}): Promise<OversightSummary> {
  const data = await runQueryWithRetry(
    async () => {
      const { data: rpcData, error } = await params.invokeSummaryRpc({
        p_scope: params.effectiveViewScope,
        p_mine_only: params.mineOnly,
        p_include_all_non_trashed_in_active: !params.canManageTraining,
        p_contributor_id: params.activeContributorId,
        p_status_filter: params.statusFilter,
        p_dataset_name: params.datasetFilter,
        p_search: params.trimmedSearch,
        p_matching_contributor_ids: params.matchingContributorIds,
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
}

export async function fetchMissingUploadProfilesMap(
  missingIds: string[]
): Promise<UserProfile[]> {
  if (missingIds.length === 0) return [];
  const { data } = await supabase
    .from('profiles')
    .select('id, email, full_name, avatar_url, role')
    .in('id', missingIds);
  return (data || []) as UserProfile[];
}

export async function fetchAllMatchingUploadIdsRpc(params: {
  effectiveViewScope: UploadViewScope;
  isAdmin: boolean;
  adminFilterMineOnly: boolean;
  canManageTraining: boolean;
  contributorFilter: string;
  statusFilter: string;
  datasetFilter: string;
  deferredSearchQuery: string;
  matchingContributorIds: string[] | null;
  sortOrder: UploadSortOrder;
  invokeMatchingIdsRpc: (args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
}): Promise<string[]> {
  const { data, error } = await params.invokeMatchingIdsRpc({
    p_scope: params.effectiveViewScope,
    p_mine_only: !params.isAdmin || params.adminFilterMineOnly,
    p_include_all_non_trashed_in_active: !params.canManageTraining,
    p_contributor_id:
      params.canManageTraining && params.contributorFilter !== 'all'
        ? params.contributorFilter
        : null,
    p_status_filter: params.statusFilter,
    p_dataset_name: params.datasetFilter,
    p_search: params.deferredSearchQuery.trim(),
    p_matching_contributor_ids: params.matchingContributorIds,
    p_sort_order: params.sortOrder,
    p_limit: MAX_BULK_SELECT_MATCHING,
  });
  if (error) throw error;
  return ((data || []) as { id: string }[]).map((row) => row.id);
}

/**
 * Fetch a paginated page of corpus uploads via RPC with automatic retry.
 */
export async function fetchCorpusUploadsPageRpc(params: {
  effectiveViewScope: UploadViewScope;
  mineOnly: boolean;
  canManageTraining: boolean;
  activeContributorId: string | null;
  statusFilter: string;
  datasetFilter: string;
  trimmedSearch: string;
  matchingContributorIds: string[] | null;
  sortOrder: UploadSortOrder;
  currentPage: number;
  pageSize: number;
}): Promise<CorpusUpload[]> {
  return runQueryWithRetry(
    async () => {
      const { data, error } = await supabase.rpc('list_corpus_uploads_page', {
        p_scope: params.effectiveViewScope,
        p_mine_only: params.mineOnly,
        p_include_all_non_trashed_in_active: !params.canManageTraining,
        p_contributor_id: params.activeContributorId,
        p_status_filter: params.statusFilter,
        p_dataset_name: params.datasetFilter,
        p_search: params.trimmedSearch,
        p_matching_contributor_ids: params.matchingContributorIds,
        p_sort_order: params.sortOrder,
        p_limit: params.pageSize,
        p_offset: params.currentPage * params.pageSize,
      });
      if (error) {
        throw error;
      }
      return (data || []) as CorpusUpload[];
    },
    { retries: 2, retryDelaysMs: [600, 1400] }
  );
}

/** Shortest gap between two upload-list reloads caused by realtime changes. */
export const UPLOADS_REALTIME_MIN_GAP_MS = 20000;

/**
 * Subscribe to corpus_uploads and profiles realtime changes.
 * Upload changes come in bursts (bulk uploads, the R2 offload marking rows every few
 * minutes), and every open tab used to reload the whole list after each one. Reloads
 * are now at most one per UPLOADS_REALTIME_MIN_GAP_MS, and none while the tab is
 * hidden: a hidden tab reloads once when it is shown again.
 */
export function subscribeCorpusUploadsRealtime(params: {
  onUploadsChanged: () => void;
  onProfilesChanged: () => void;
}): () => void {
  let uploadsTimer: ReturnType<typeof setTimeout> | null = null;
  let profileDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let lastUploadsReload = 0;
  let pendingWhileHidden = false;
  const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

  const reloadUploads = () => {
    uploadsTimer = null;
    if (isHidden()) {
      pendingWhileHidden = true;
      return;
    }
    lastUploadsReload = Date.now();
    params.onUploadsChanged();
  };
  const scheduleUploadsReload = () => {
    if (uploadsTimer) return;
    const wait = Math.max(2500, lastUploadsReload + UPLOADS_REALTIME_MIN_GAP_MS - Date.now());
    uploadsTimer = setTimeout(reloadUploads, wait);
  };
  const onVisibility = () => {
    if (!isHidden() && pendingWhileHidden) {
      pendingWhileHidden = false;
      scheduleUploadsReload();
    }
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);

  const channel = supabase
    .channel(uniqueRealtimeChannelName('corpus_uploads_realtime'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'corpus_uploads' }, scheduleUploadsReload)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
      if (profileDebounceTimer) clearTimeout(profileDebounceTimer);
      profileDebounceTimer = setTimeout(() => {
        params.onProfilesChanged();
      }, 400);
    })
    .subscribe();

  return () => {
    if (uploadsTimer) clearTimeout(uploadsTimer);
    if (profileDebounceTimer) clearTimeout(profileDebounceTimer);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    supabase.removeChannel(channel);
  };
}

/**
 * Fetch upload page rows, oversight summary, and optional contributor directory + missing profiles.
 */
export async function fetchUploadsOverviewBundle(params: {
  effectiveViewScope: UploadViewScope;
  mineOnly: boolean;
  canManageTraining: boolean;
  activeContributorId: string | null;
  statusFilter: string;
  datasetFilter: string;
  trimmedSearch: string;
  matchingContributorIds: string[] | null;
  sortOrder: UploadSortOrder;
  currentPage: number;
  pageSize: number;
  isAdmin: boolean;
  adminFilterMineOnly: boolean;
  shouldFetchContributors: boolean;
  cachedContributors: ContributorSummary[];
  tokenHint: string | null;
  onContributorsLoaded: () => void;
}) {
  const loadContributors = async () => {
    const fallbackMap = buildProfileMapFromContributors(params.cachedContributors);
    if (!params.isAdmin || params.adminFilterMineOnly) {
      return {
        fetched: false,
        loadedFromEdge: false,
        list: [] as ContributorSummary[],
        profileMap: new Map<string, UserProfile>(),
      };
    }
    if (!params.shouldFetchContributors) {
      return {
        fetched: false,
        loadedFromEdge: false,
        list: params.cachedContributors,
        profileMap: fallbackMap,
      };
    }
    try {
      const list = await fetchEdgeContributorsDirectory(params.tokenHint);
      if (!list) {
        return {
          fetched: true,
          loadedFromEdge: false,
          list: params.cachedContributors,
          profileMap: fallbackMap,
        };
      }
      params.onContributorsLoaded();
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
        list: params.cachedContributors,
        profileMap: fallbackMap,
      };
    }
  };

  const [uploadRows, summaryData, contributorResult] = await Promise.all([
    fetchCorpusUploadsPageRpc({
      effectiveViewScope: params.effectiveViewScope,
      mineOnly: params.mineOnly,
      canManageTraining: params.canManageTraining,
      activeContributorId: params.activeContributorId,
      statusFilter: params.statusFilter,
      datasetFilter: params.datasetFilter,
      trimmedSearch: params.trimmedSearch,
      matchingContributorIds: params.matchingContributorIds,
      sortOrder: params.sortOrder,
      currentPage: params.currentPage,
      pageSize: params.pageSize,
    }),
    fetchOversightSummaryRpc({
      effectiveViewScope: params.effectiveViewScope,
      mineOnly: params.mineOnly,
      canManageTraining: params.canManageTraining,
      activeContributorId: params.activeContributorId,
      statusFilter: params.statusFilter,
      datasetFilter: params.datasetFilter,
      trimmedSearch: params.trimmedSearch,
      matchingContributorIds: params.matchingContributorIds,
      invokeSummaryRpc: (args) => supabase.rpc('get_corpus_oversight_summary', args),
    }),
    loadContributors(),
  ]);

  let missingProfiles: UserProfile[] = [];
  if (params.isAdmin && !params.adminFilterMineOnly) {
    const missingIds = Array.from(
      new Set(
        uploadRows
          .map((r) => r.uploaded_by)
          .filter((uid) => !contributorResult.profileMap.has(uid))
      )
    );
    if (missingIds.length > 0) {
      missingProfiles = await fetchMissingUploadProfilesMap(missingIds);
    }
  }

  return { uploadRows, summaryData, contributorResult, missingProfiles };
}
