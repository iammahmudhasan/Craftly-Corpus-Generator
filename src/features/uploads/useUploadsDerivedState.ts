import { useMemo } from 'react';
import {
  computePaginatedSerialMap,
  resolveArchiveDisplayInfo,
  SERVER_PAGE_SIZE,
  type ContributorSummary,
  type OversightSummary,
  type UploadSortOrder,
} from '../../lib/bulkDelete';
import type { CorpusUpload, UserProfile } from '../../types/database';
import { formatUploadTimestamp } from './uploadRow.model';
import {
  applyProfileUpdatesToContributors,
  buildContributorRoleSections,
} from './uploadsDerived.model';
import {
  buildStatusFilterOptions,
  buildUploadDisplayMap,
  computeSerialByIdMap,
} from './uploadsDisplay.model';

/**
 * Memoized derived datasets, contributors, filter options, and row display maps for UploadsTable.
 */
export function useUploadsDerivedState(params: {
  uploads: CorpusUpload[];
  oversightSummary: OversightSummary;
  contributors: ContributorSummary[];
  currentUserId: string | null;
  profile: UserProfile | null | undefined;
  canManageTraining: boolean;
  contributorFilter: string;
  statusFilter: string;
  datasetFilter: string;
  deferredSearchQuery: string;
  sortOrder: UploadSortOrder;
  currentPage: number;
}) {
  const {
    uploads,
    oversightSummary,
    contributors,
    currentUserId,
    profile,
    canManageTraining,
    contributorFilter,
    statusFilter,
    datasetFilter,
    deferredSearchQuery,
    sortOrder,
    currentPage,
  } = params;

  const uniqueDatasets = useMemo(() => {
    const merged = new Set(oversightSummary.datasets);
    for (const u of uploads) if (u.dataset_name) merged.add(u.dataset_name);
    return Array.from(merged).sort((a, b) => a.localeCompare(b));
  }, [oversightSummary.datasets, uploads]);

  const effectiveContributors = useMemo(
    () =>
      !currentUserId || !profile
        ? contributors
        : applyProfileUpdatesToContributors(
            contributors,
            currentUserId,
            profile.full_name ?? null,
            profile.avatar_url ?? null
          ),
    [contributors, currentUserId, profile]
  );

  const contributorSections = useMemo(
    () => buildContributorRoleSections(effectiveContributors),
    [effectiveContributors]
  );

  const selectedContributor = useMemo(
    () =>
      contributorFilter === 'all'
        ? null
        : effectiveContributors.find((c) => c.id === contributorFilter) ?? null,
    [effectiveContributors, contributorFilter]
  );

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
    [
      uploads,
      oversightSummary.filtered_total,
      currentPage,
      sortOrder,
      canManageTraining,
      currentUserId,
      profile,
    ]
  );

  const statusFilterOptions = useMemo(
    () => buildStatusFilterOptions(canManageTraining, oversightSummary.status_counts),
    [canManageTraining, oversightSummary.status_counts]
  );

  const selectedStatusOption = useMemo(
    () => statusFilterOptions.find((opt) => opt.value === statusFilter) ?? statusFilterOptions[0],
    [statusFilterOptions, statusFilter]
  );

  const serialById = useMemo(
    () =>
      computeSerialByIdMap(
        uploads,
        oversightSummary.filtered_total,
        currentPage,
        sortOrder,
        canManageTraining,
        computePaginatedSerialMap
      ),
    [uploads, oversightSummary.filtered_total, currentPage, sortOrder, canManageTraining]
  );

  const filteredTotal = oversightSummary.filtered_total;
  const totalPages = Math.max(1, Math.ceil(filteredTotal / SERVER_PAGE_SIZE));
  const hasSecondaryFilters = Boolean(
    deferredSearchQuery.trim() ||
      (canManageTraining && contributorFilter !== 'all') ||
      statusFilter !== 'all' ||
      datasetFilter !== 'all'
  );

  return {
    uniqueDatasets,
    effectiveContributors,
    contributorSections,
    selectedContributor,
    uploadDisplayById,
    statusFilterOptions,
    selectedStatusOption,
    serialById,
    filteredTotal,
    totalPages,
    hasSecondaryFilters,
  };
}
