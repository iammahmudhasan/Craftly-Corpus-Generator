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
import type { UserProfile } from '../../types/database';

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
