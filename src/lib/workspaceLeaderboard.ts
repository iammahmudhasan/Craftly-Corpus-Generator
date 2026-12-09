export interface CorpusLeaderboardRow {
  user_id: string;
  display_name: string;
  avatar_url?: string | null;
  position_title?: string | null;
  role?: string | null;
  active_count: number;
  training_count: number;
  completed_count: number;
  qc_passed_count: number;
  total_size_bytes: number;
  last_upload_at: string | null;
  updated_at?: string | null;
}

export function isAdminLeaderboardEntry(row: {
  role?: string | null;
  is_admin?: boolean | null;
  position_title?: string | null;
}): boolean {
  if (row.is_admin === true) return true;
  if (typeof row.role === 'string' && row.role.trim().toLowerCase() === 'admin') return true;
  if (typeof row.position_title === 'string' && row.position_title.trim().toLowerCase() === 'admin') {
    return true;
  }
  return false;
}

export interface RankedLeaderboardEntry extends CorpusLeaderboardRow {
  rank: number;
  sharePct: number;
  barPct: number;
  isCurrentUser: boolean;
}

export interface RankedLeaderboardSummary {
  entries: RankedLeaderboardEntry[];
  topEntry: RankedLeaderboardEntry | null;
  currentUserEntry: RankedLeaderboardEntry | null;
  totalArchives: number;
  totalTraining: number;
  totalCompleted: number;
  totalBytes: number;
  contributorCount: number;
}

const LEADERBOARD_CACHE_KEY = 'craftly_corpus_leaderboard_v2';

export function formatLeaderboardBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function normalizeLeaderboardRows(rows: ReadonlyArray<Partial<CorpusLeaderboardRow>>): CorpusLeaderboardRow[] {
  return rows
    .filter((row): row is Partial<CorpusLeaderboardRow> & { user_id: string } =>
      Boolean(row && typeof row.user_id === 'string' && row.user_id.trim())
    )
    .map((row) => ({
      user_id: row.user_id,
      display_name:
        (typeof row.display_name === 'string' && row.display_name.trim()) || 'Contributor',
      avatar_url: row.avatar_url ?? null,
      position_title:
        (typeof row.position_title === 'string' && row.position_title.trim()) || 'Contributor',
      role: typeof row.role === 'string' && row.role.trim() ? row.role.trim().toLowerCase() : null,
      active_count: Math.max(0, Number(row.active_count || 0)),
      training_count: Math.max(0, Number(row.training_count || 0)),
      completed_count: Math.max(0, Number(row.completed_count || 0)),
      qc_passed_count: Math.max(0, Number(row.qc_passed_count || 0)),
      total_size_bytes: Math.max(0, Number(row.total_size_bytes || 0)),
      last_upload_at: row.last_upload_at ?? null,
      updated_at: row.updated_at ?? null,
    }));
}

export function rankLeaderboardEntries(
  rows: ReadonlyArray<Partial<CorpusLeaderboardRow>>,
  currentUserId?: string | null
): RankedLeaderboardSummary {
  const normalized = normalizeLeaderboardRows(rows).filter(
    (r) => r.active_count > 0 && !isAdminLeaderboardEntry(r)
  );
  const sorted = [...normalized].sort((a, b) => {
    if (b.active_count !== a.active_count) return b.active_count - a.active_count;
    if (b.completed_count !== a.completed_count) return b.completed_count - a.completed_count;
    if (b.total_size_bytes !== a.total_size_bytes) return b.total_size_bytes - a.total_size_bytes;
    return a.display_name.localeCompare(b.display_name);
  });

  const totalArchives = sorted.reduce((sum, r) => sum + r.active_count, 0);
  const totalTraining = sorted.reduce((sum, r) => sum + r.training_count, 0);
  const totalCompleted = sorted.reduce((sum, r) => sum + r.completed_count, 0);
  const totalBytes = sorted.reduce((sum, r) => sum + r.total_size_bytes, 0);
  const maxCount = Math.max(1, sorted[0]?.active_count ?? 1);

  const entries: RankedLeaderboardEntry[] = sorted.map((row, idx) => {
    const sharePct =
      totalArchives > 0 ? Number(((row.active_count / totalArchives) * 100).toFixed(1)) : 0;
    const barPct = Math.max(6, Math.round((row.active_count / maxCount) * 100));
    return {
      ...row,
      rank: idx + 1,
      sharePct,
      barPct,
      isCurrentUser: Boolean(currentUserId && row.user_id === currentUserId),
    };
  });

  return {
    entries,
    topEntry: entries[0] ?? null,
    currentUserEntry: entries.find((e) => e.isCurrentUser) ?? null,
    totalArchives,
    totalTraining,
    totalCompleted,
    totalBytes,
    contributorCount: entries.length,
  };
}

export function applyLeaderboardRealtimeEvent(
  current: CorpusLeaderboardRow[],
  payload: {
    eventType: 'INSERT' | 'UPDATE' | 'DELETE';
    newRow?: Partial<CorpusLeaderboardRow> | null;
    oldRow?: { user_id?: string | null } | null;
  }
): CorpusLeaderboardRow[] {
  if (payload.eventType === 'DELETE') {
    const removedUid = payload.oldRow?.user_id;
    if (!removedUid) return current;
    return current.filter((row) => row.user_id !== removedUid);
  }
  if (!payload.newRow?.user_id) return current;
  const normalizedIncoming = normalizeLeaderboardRows([payload.newRow])[0];
  if (!normalizedIncoming) return current;
  const without = current.filter((row) => row.user_id !== normalizedIncoming.user_id);
  return [...without, normalizedIncoming];
}

export interface ContributorSummaryLike {
  id: string;
  full_name?: string | null;
  avatar_url?: string | null;
  role?: string | null;
  is_admin?: boolean | null;
  upload_count?: number | string | null;
  total_size_bytes?: number | string | null;
}

const CONTRIBUTORS_SYNC_EVENT = 'craftly:contributors-synced';

export function mapContributorsToLeaderboardRows(
  contributors: ReadonlyArray<ContributorSummaryLike>
): CorpusLeaderboardRow[] {
  return normalizeLeaderboardRows(
    contributors
      .filter((c) => Number(c.upload_count || 0) > 0 && !isAdminLeaderboardEntry(c))
      .map((c) => ({
        user_id: c.id,
        display_name: c.full_name?.trim() || 'Contributor',
        avatar_url: c.avatar_url ?? null,
        position_title: 'Contributor',
        role: 'contributor',
        active_count: Number(c.upload_count || 0),
        training_count: 0,
        completed_count: 0,
        qc_passed_count: 0,
        total_size_bytes: Number(c.total_size_bytes || 0),
        last_upload_at: null,
      }))
  );
}

export function emitContributorsLeaderboardSync(
  contributors: ReadonlyArray<ContributorSummaryLike>
): void {
  if (typeof window === 'undefined' || !Array.isArray(contributors) || contributors.length === 0) {
    return;
  }
  window.dispatchEvent(
    new CustomEvent<ContributorSummaryLike[]>(CONTRIBUTORS_SYNC_EVENT, {
      detail: [...contributors],
    })
  );
}

export function subscribeContributorsLeaderboardSync(
  onContributors: (rows: CorpusLeaderboardRow[]) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<ContributorSummaryLike[]>;
    if (!Array.isArray(custom.detail)) return;
    const mapped = mapContributorsToLeaderboardRows(custom.detail);
    if (mapped.length > 0) {
      onContributors(mapped);
    }
  };
  window.addEventListener(CONTRIBUTORS_SYNC_EVENT, handler);
  return () => {
    window.removeEventListener(CONTRIBUTORS_SYNC_EVENT, handler);
  };
}

export function readLeaderboardCache(): CorpusLeaderboardRow[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LEADERBOARD_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? normalizeLeaderboardRows(parsed as CorpusLeaderboardRow[]) : [];
  } catch {
    return [];
  }
}

export function writeLeaderboardCache(rows: ReadonlyArray<CorpusLeaderboardRow>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      LEADERBOARD_CACHE_KEY,
      JSON.stringify(normalizeLeaderboardRows(rows).slice(0, 200))
    );
  } catch {
    // Ignore storage quota errors
  }
}
