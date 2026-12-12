import {
  normalizeLeaderboardRows,
  type CorpusLeaderboardRow,
  type RankedLeaderboardEntry,
} from '../../lib/workspaceLeaderboard';
import type { OwnUploadSummaryRecord } from './leaderboard.types';

/** Return true when an error indicates the leaderboard relation or RPC is missing. */
export function isMissingLeaderboardRelationError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === '42883' ||
    msg.includes('corpus_leaderboard_stats') ||
    msg.includes('get_corpus_leaderboard') ||
    msg.includes('does not exist') ||
    msg.includes('could not find')
  );
}

/** Format an ISO sync timestamp into a compact localized wall-clock label. */
export function formatUpdatedClock(iso: string | null): string {
  if (!iso) return 'Live';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Live';
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/** Aggregate a contributor's own non-trashed uploads into a single fallback row. */
export function aggregateOwnUploadFallbackRows(
  ownRows: OwnUploadSummaryRecord[],
  currentUserId: string,
  currentUserName?: string | null
): CorpusLeaderboardRow[] {
  let trainingCount = 0;
  let completedCount = 0;
  let qcPassedCount = 0;
  let totalBytes = 0;
  let latestAt: string | null = null;

  for (const item of ownRows) {
    if (item.training_status === 'in_training') trainingCount += 1;
    if (item.training_status === 'completed' || item.status === 'completed') {
      completedCount += 1;
    }
    if (item.quality_status === 'quality_passed') qcPassedCount += 1;
    totalBytes += Number(item.file_size_bytes || 0);
    if (item.created_at && (!latestAt || item.created_at > latestAt)) {
      latestAt = item.created_at;
    }
  }

  return normalizeLeaderboardRows([
    {
      user_id: currentUserId,
      display_name: currentUserName?.trim() || 'You',
      position_title: 'Contributor',
      active_count: ownRows.length,
      training_count: trainingCount,
      completed_count: completedCount,
      qc_passed_count: qcPassedCount,
      total_size_bytes: totalBytes,
      last_upload_at: latestAt,
    },
  ]);
}

/** Filter ranked leaderboard entries by contributor name or position title. */
export function filterLeaderboardEntries(
  entries: RankedLeaderboardEntry[],
  searchQuery: string
): RankedLeaderboardEntry[] {
  const q = searchQuery.trim().toLowerCase();
  if (!q) return entries;
  return entries.filter(
    (entry) =>
      entry.display_name.toLowerCase().includes(q) ||
      String(entry.position_title || '').toLowerCase().includes(q)
  );
}
