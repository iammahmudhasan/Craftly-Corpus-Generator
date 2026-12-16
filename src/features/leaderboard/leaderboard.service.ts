import { supabase } from '../../lib/supabase';
import { fetchWithNetworkRetry } from '../../lib/networkRetry';
import { readUploadsSnapshot } from '../../lib/uploadsCache';
import {
  applyLeaderboardRealtimeEvent,
  mapContributorsToLeaderboardRows,
  normalizeLeaderboardRows,
  readLeaderboardCache,
  writeLeaderboardCache,
  type ContributorSummaryLike,
  type CorpusLeaderboardRow,
} from '../../lib/workspaceLeaderboard';
import {
  CAPABILITY_NEGATIVE_TTL_MS,
  MISSING_EDGE_CACHE_KEY,
  MISSING_TABLE_CACHE_KEY,
} from './leaderboard.constants';
import {
  aggregateOwnUploadFallbackRows,
  isMissingLeaderboardRelationError,
} from './leaderboard.model';
import type { OwnUploadSummaryRecord } from './leaderboard.types';
import { uniqueRealtimeChannelName } from '../../lib/realtimeChannel';

/** Read a session-cached negative capability flag. */
export function readCachedCapabilitySkip(key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return false;
    return Number(raw) > Date.now();
  } catch {
    return false;
  }
}

/** Persist or clear a temporary negative capability flag in sessionStorage. */
export function writeCachedCapabilitySkip(key: string, skip: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (skip) {
      window.sessionStorage.setItem(
        key,
        String(Date.now() + CAPABILITY_NEGATIVE_TTL_MS)
      );
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

/** Seed initial leaderboard rows from local cache or admin upload snapshot. */
export function seedInitialLeaderboardRows(
  currentUserId: string | null,
  isAdmin: boolean
): CorpusLeaderboardRow[] {
  const cached = readLeaderboardCache();
  if (cached.length > 0) return cached;
  if (isAdmin && currentUserId) {
    const snapshot = readUploadsSnapshot(currentUserId, 'admin_all', true);
    if (snapshot?.contributors?.length) {
      const mapped = mapContributorsToLeaderboardRows(snapshot.contributors);
      if (mapped.length > 0) {
        writeLeaderboardCache(mapped);
        return mapped;
      }
    }
  }
  return [];
}

/** Query the contributor's own uploads as a last-resort scoped fallback. */
export async function fetchOwnFallbackRows(
  currentUserId: string | null,
  currentUserName?: string | null
): Promise<CorpusLeaderboardRow[] | null> {
  if (!currentUserId) return null;
  const ownRes = await supabase
    .from('corpus_uploads')
    .select('file_size_bytes, training_status, quality_status, status, created_at')
    .eq('uploaded_by', currentUserId)
    .eq('is_trashed', false)
    .neq('status', 'failed');

  if (ownRes.error || !Array.isArray(ownRes.data)) return null;
  return aggregateOwnUploadFallbackRows(
    ownRes.data as OwnUploadSummaryRecord[],
    currentUserId,
    currentUserName
  );
}

/** Fetch live leaderboard rows from the primary table, Edge fallbacks, or own uploads. */
export async function fetchLeaderboardData(options: {
  isAdmin: boolean;
  currentUserId: string | null;
  currentUserName?: string | null;
  accessToken?: string;
  forceProbe: boolean;
  statsTable: string;
  edgeAction: string;
}): Promise<{ rows: CorpusLeaderboardRow[]; scopedMine: boolean } | null> {
  const {
    isAdmin,
    currentUserId,
    currentUserName,
    accessToken,
    forceProbe,
    statsTable,
    edgeAction,
  } = options;

  const skipTable = !forceProbe && readCachedCapabilitySkip(MISSING_TABLE_CACHE_KEY);

  // 1. Primary ultra-fast DB query (~40-80ms): trigger-maintained stats table
  if (!skipTable) {
    const tableRes = await supabase
      .from(statsTable)
      .select(
        'user_id, display_name, avatar_url, position_title, active_count, training_count, completed_count, qc_passed_count, total_size_bytes, last_upload_at, updated_at'
      )
      .gt('active_count', 0)
      .order('active_count', { ascending: false })
      .order('completed_count', { ascending: false })
      .order('total_size_bytes', { ascending: false });

    if (!tableRes.error && Array.isArray(tableRes.data)) {
      writeCachedCapabilitySkip(MISSING_TABLE_CACHE_KEY, false);
      const normalized = normalizeLeaderboardRows(
        tableRes.data as Partial<CorpusLeaderboardRow>[]
      );
      writeLeaderboardCache(normalized);
      return { rows: normalized, scopedMine: false };
    }

    if (isMissingLeaderboardRelationError(tableRes.error)) {
      writeCachedCapabilitySkip(MISSING_TABLE_CACHE_KEY, true);
    }
  }

  // 2. Fast Edge / parallel fallback (zero retries, never stalls on undeployed GET generation_plan)
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

  if (isAdmin) {
    if (supabaseUrl && anonKey && accessToken) {
      const contribResp = await fetchWithNetworkRetry(
        `${supabaseUrl}/functions/v1/corpus-upload?action=contributors`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            apikey: anonKey,
          },
        },
        { retries: 0, timeoutMs: 8000 }
      ).catch(() => null);

      if (contribResp?.ok) {
        const payload = (await contribResp.json().catch(() => ({}))) as {
          contributors?: ContributorSummaryLike[];
        };
        if (Array.isArray(payload.contributors)) {
          const mapped = mapContributorsToLeaderboardRows(payload.contributors);
          writeLeaderboardCache(mapped);
          return { rows: mapped, scopedMine: false };
        }
      }
    }
    return null;
  }

  // Non-admin Contributor: race Edge leaderboard endpoint in parallel with own uploads
  const skipEdge = !forceProbe && readCachedCapabilitySkip(MISSING_EDGE_CACHE_KEY);
  const edgePromise =
    !skipEdge && supabaseUrl && anonKey && accessToken
      ? fetchWithNetworkRetry(
          `${supabaseUrl}/functions/v1/corpus-upload?${edgeAction}`,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              apikey: anonKey,
            },
          },
          { retries: 0, timeoutMs: 2500 }
        ).catch(() => null)
      : Promise.resolve(null);

  const [lbResp, ownFallback] = await Promise.all([
    edgePromise,
    fetchOwnFallbackRows(currentUserId, currentUserName),
  ]);

  if (lbResp?.ok) {
    const payload = (await lbResp.json().catch(() => ({}))) as {
      code?: string;
      entries?: Partial<CorpusLeaderboardRow>[];
    };
    if (Array.isArray(payload.entries)) {
      writeCachedCapabilitySkip(MISSING_EDGE_CACHE_KEY, false);
      const normalized = normalizeLeaderboardRows(payload.entries);
      writeLeaderboardCache(normalized);
      return { rows: normalized, scopedMine: false };
    }
    if (payload.code === 'generation_plan' || payload.code === 'index_incomplete') {
      writeCachedCapabilitySkip(MISSING_EDGE_CACHE_KEY, true);
    }
  } else if (lbResp && !lbResp.ok) {
    writeCachedCapabilitySkip(MISSING_EDGE_CACHE_KEY, true);
  }

  if (ownFallback) {
    return { rows: ownFallback, scopedMine: true };
  }
  return null;
}

/** Subscribe to Supabase Realtime deltas on stats and corpus upload tables. */
export function subscribeLeaderboardRealtime(params: {
  statsTable: string;
  onStatsDelta: (
    eventType: 'INSERT' | 'UPDATE' | 'DELETE',
    newRow: Partial<CorpusLeaderboardRow> | null,
    oldRow: { user_id?: string | null } | null
  ) => void;
  onUploadsChanged: () => void;
}): () => void {
  const channel = supabase
    .channel(uniqueRealtimeChannelName('corpus-live-leaderboard-realtime'))
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: params.statsTable },
      (payload) => {
        params.onStatsDelta(
          payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE',
          (payload.new ?? null) as Partial<CorpusLeaderboardRow> | null,
          (payload.old ?? null) as { user_id?: string | null } | null
        );
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'corpus_uploads' },
      () => {
        params.onUploadsChanged();
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

export { applyLeaderboardRealtimeEvent, writeLeaderboardCache };
