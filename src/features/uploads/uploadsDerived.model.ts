import type { ContributorSummary } from '../../lib/bulkDelete';
import { groupContributorsByRole } from '../../lib/bulkDelete';
import type { CorpusUpload, TrainingStatus, UploadStatus, UserProfile } from '../../types/database';
import { readUploadsSnapshot, type UploadsCacheScope } from '../../lib/uploadsCache';
import type { UploadDisplayEntry } from './uploadsDisplay.model';

/**
 * Mirror live current-user profile name/avatar changes into cached contributor summaries.
 */
export function applyProfileUpdatesToContributors(
  prev: ContributorSummary[],
  currentUserId: string,
  fullName: string | null,
  avatarUrl: string | null
): ContributorSummary[] {
  if (prev.length === 0) return prev;
  let changed = false;
  const updated = prev.map((c) => {
    if (c.id !== currentUserId) return c;
    if ((c.avatar_url ?? null) === avatarUrl && (c.full_name ?? null) === fullName) {
      return c;
    }
    changed = true;
    return { ...c, full_name: fullName, avatar_url: avatarUrl };
  });
  return changed ? updated : prev;
}

/**
 * Mirror live current-user profile name/avatar changes into cached upload rows.
 */
export function applyProfileUpdatesToUploads(
  prev: CorpusUpload[],
  currentUserId: string,
  profile: UserProfile,
  userEmail: string | null
): CorpusUpload[] {
  if (prev.length === 0) return prev;
  const nextAvatarUrl = profile.avatar_url ?? null;
  const nextFullName = profile.full_name ?? null;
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
        email: currentProfile?.email ?? userEmail ?? null,
        full_name: nextFullName,
        avatar_url: nextAvatarUrl,
        role: currentProfile?.role ?? profile.role,
      },
    };
  });
  return changed ? updated : prev;
}

/**
 * Check whether any active non-failed upload has drifted from its canonical serial path.
 */
export function hasDriftedSerialPath(uploads: CorpusUpload[]): boolean {
  return uploads.some((row) => {
    if (row.is_trashed || row.status === 'failed' || !row.corpus_seq || row.corpus_seq < 1) {
      return false;
    }
    const expectedSuffix = `/corpus_${String(row.corpus_seq).padStart(6, '0')}.zip`;
    return !String(row.storage_path || '').endsWith(expectedSuffix);
  });
}

/**
 * Resolve contributor IDs matching the active text query for oversight filtering.
 */
export function computeMatchingContributorIds(
  query: string,
  canManageTraining: boolean,
  contributors: ContributorSummary[]
): string[] | null {
  const q = query.trim().toLowerCase();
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
}

/**
 * Partition contributors into non-empty Contributors and Admins dropdown sections.
 */
export function buildContributorRoleSections(effectiveContributors: ContributorSummary[]) {
  const { regularContributors, adminContributors } = groupContributorsByRole(effectiveContributors);
  return [
    { key: 'contributors', label: 'Contributors', items: regularContributors, isAdminSection: false },
    { key: 'admins', label: 'Admins', items: adminContributors, isAdminSection: true },
  ].filter((sec) => sec.items.length > 0);
}

/**
 * Summarize per-contributor counts for the permanent delete confirmation modal.
 */
export function computeSelectedContributorBreakdown(
  pendingPermanentDeleteIds: string[] | null,
  uploads: CorpusUpload[],
  uploadDisplayById: Map<string, UploadDisplayEntry>
): { label: string; count: number }[] {
  if (!pendingPermanentDeleteIds || pendingPermanentDeleteIds.length === 0) return [];
  const targetSet = new Set(pendingPermanentDeleteIds);
  const counts = new Map<string, { label: string; count: number }>();
  for (const u of uploads) {
    if (!targetSet.has(u.id)) continue;
    const label = uploadDisplayById.get(u.id)?.uploaderName || `User ${u.uploaded_by.slice(0, 8)}`;
    const prev = counts.get(u.uploaded_by) ?? { label, count: 0 };
    prev.count += 1;
    counts.set(u.uploaded_by, prev);
  }
  if (counts.size === 0 && pendingPermanentDeleteIds.length > 0) {
    return [{ label: 'Selected archives across pages', count: pendingPermanentDeleteIds.length }];
  }
  return Array.from(counts.values()).sort((a, b) => b.count - a.count);
}

/**
 * Apply optimistic training/quality state transitions to an upload row.
 */
export function mapTrainingOptimisticUploadRow(
  u: CorpusUpload,
  trainingStatus: TrainingStatus,
  nowIso: string,
  mappedStatus: UploadStatus
): CorpusUpload {
  const passedQc =
    trainingStatus === 'in_training' &&
    u.in_quality_queue &&
    u.quality_status === 'in_quality_check';
  return {
    ...u,
    training_status: trainingStatus,
    in_quality_queue: trainingStatus === 'in_training' ? false : u.in_quality_queue,
    quality_status: passedQc ? 'quality_passed' : u.quality_status,
    quality_checked_at: passedQc ? u.quality_checked_at || nowIso : u.quality_checked_at,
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
  };
}

/**
 * Format canonical serial ZIP download filename when admin oversight is enabled.
 */
export function formatCorpusDownloadFilename(
  canManageTraining: boolean,
  corpusSeq: number | null,
  originalFilename: string
): string {
  if (canManageTraining && typeof corpusSeq === 'number' && Number.isInteger(corpusSeq) && corpusSeq > 0) {
    return `corpus_${String(corpusSeq).padStart(6, '0')}.zip`;
  }
  return originalFilename;
}

/**
 * Clamp pagination index when filtered total shrinks below current offset.
 */
export function resolveClampedPageIndex(
  currentPage: number,
  filteredTotal: number,
  pageSize: number
): number {
  if (currentPage <= 0) return currentPage;
  if (filteredTotal === 0) return 0;
  if (currentPage * pageSize >= filteredTotal) {
    return Math.max(0, Math.ceil(filteredTotal / pageSize) - 1);
  }
  return currentPage;
}

/**
 * Enrich upload rows with resolved uploader profiles for admin views.
 */
export function enrichUploadsWithProfiles(
  uploadRows: CorpusUpload[],
  profileMap: Map<string, UserProfile>,
  missingProfiles: UserProfile[]
): CorpusUpload[] {
  for (const p of missingProfiles) {
    profileMap.set(p.id, p);
  }
  return uploadRows.map((upload) => ({
    ...upload,
    uploader_profile: profileMap.get(upload.uploaded_by) || null,
  }));
}

/**
 * Hydrate initial uploads snapshot synchronously on first render when user is ready.
 */
export function resolveInitialUploadsSnapshot(
  currentUserId: string | null,
  isResolvingProfile: boolean,
  cacheScope: UploadsCacheScope,
  isAdmin: boolean
) {
  const key = !isResolvingProfile && currentUserId ? `${currentUserId}:${cacheScope}` : null;
  const snapshot =
    !isResolvingProfile && currentUserId
      ? readUploadsSnapshot(currentUserId, cacheScope, isAdmin)
      : null;
  return { key, snapshot };
}

/**
 * Check whether all pagination, scope, sort, and filter controls are at their default landing values.
 */
export function isDefaultUploadsLanding(params: {
  currentPage: number;
  effectiveViewScope: string;
  sortOrder: string;
  contributorFilter: string;
  statusFilter: string;
  datasetFilter: string;
  trimmedSearch: string;
}): boolean {
  return (
    params.currentPage === 0 &&
    params.effectiveViewScope === 'active' &&
    params.sortOrder === 'desc' &&
    params.contributorFilter === 'all' &&
    params.statusFilter === 'all' &&
    params.datasetFilter === 'all' &&
    params.trimmedSearch === ''
  );
}
