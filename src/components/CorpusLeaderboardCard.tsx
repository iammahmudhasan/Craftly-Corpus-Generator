import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Award, RefreshCw, Search, Trophy } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { fetchWithNetworkRetry } from '../lib/networkRetry';
import { readUploadsSnapshot } from '../lib/uploadsCache';
import { UserAvatar } from './UserAvatar';
import {
  applyLeaderboardRealtimeEvent,
  formatLeaderboardBytes,
  mapContributorsToLeaderboardRows,
  normalizeLeaderboardRows,
  rankLeaderboardEntries,
  readLeaderboardCache,
  subscribeContributorsLeaderboardSync,
  writeLeaderboardCache,
  type ContributorSummaryLike,
  type CorpusLeaderboardRow,
} from '../lib/workspaceLeaderboard';

interface CorpusLeaderboardCardProps {
  isAdmin: boolean;
  currentUserId: string | null;
  currentUserName?: string | null;
  refreshTrigger?: number;
}

const MISSING_TABLE_CACHE_KEY = 'craftly_lb_missing_table_until';
const MISSING_EDGE_CACHE_KEY = 'craftly_lb_missing_edge_until';
const CAPABILITY_NEGATIVE_TTL_MS = 3 * 60 * 1000;

function readCachedCapabilitySkip(key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return false;
    return Number(raw) > Date.now();
  } catch {
    return false;
  }
}

function writeCachedCapabilitySkip(key: string, skip: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (skip) {
      window.sessionStorage.setItem(key, String(Date.now() + CAPABILITY_NEGATIVE_TTL_MS));
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

function seedInitialLeaderboardRows(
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

function isMissingLeaderboardRelationError(err: { code?: string; message?: string } | null | undefined): boolean {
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

function formatUpdatedClock(iso: string | null): string {
  if (!iso) return 'Live';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Live';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export const CorpusLeaderboardCard: React.FC<CorpusLeaderboardCardProps> = ({
  isAdmin,
  currentUserId,
  currentUserName,
  refreshTrigger = 0,
}) => {
  const { session } = useAuth();
  const [rows, setRows] = useState<CorpusLeaderboardRow[]>(() =>
    seedInitialLeaderboardRows(currentUserId, isAdmin)
  );
  const [loading, setLoading] = useState<boolean>(
    () => seedInitialLeaderboardRows(currentUserId, isAdmin).length === 0
  );
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isFallbackScopedMine, setIsFallbackScopedMine] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const fetchInFlightRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);

  // Instant 0ms bridge: mirror contributor stats whenever UploadsTable loads or refreshes
  useEffect(() => {
    return subscribeContributorsLeaderboardSync((syncedRows) => {
      setRows((prev) => {
        // Keep richer DB stats if table is already available
        if (prev.some((r) => r.training_count > 0 || r.completed_count > 0 || r.qc_passed_count > 0)) {
          return prev;
        }
        writeLeaderboardCache(syncedRows);
        return syncedRows;
      });
      setLoading(false);
      setIsFallbackScopedMine(false);
      setLastSyncedAt(new Date().toISOString());
    });
  }, []);

  const fetchOwnFallbackRows = useCallback(async (): Promise<CorpusLeaderboardRow[] | null> => {
    if (!currentUserId) return null;
    const ownRes = await supabase
      .from('corpus_uploads')
      .select('file_size_bytes, training_status, quality_status, status, created_at')
      .eq('uploaded_by', currentUserId)
      .eq('is_trashed', false)
      .neq('status', 'failed');

    if (ownRes.error || !Array.isArray(ownRes.data)) return null;
    const ownRows = ownRes.data as Array<{
      file_size_bytes?: number | null;
      training_status?: string | null;
      quality_status?: string | null;
      status?: string | null;
      created_at?: string | null;
    }>;
    let trainingCount = 0;
    let completedCount = 0;
    let qcPassedCount = 0;
    let totalBytes = 0;
    let latestAt: string | null = null;
    for (const item of ownRows) {
      if (item.training_status === 'in_training') trainingCount += 1;
      if (item.training_status === 'completed' || item.status === 'completed') completedCount += 1;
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
  }, [currentUserId, currentUserName]);

  const loadLeaderboard = useCallback(
    async (silent = false, forceProbe = false) => {
      if (fetchInFlightRef.current) return;
      fetchInFlightRef.current = true;
      if (!silent) {
        setRefreshing(true);
      }

      try {
        const skipTable = !forceProbe && readCachedCapabilitySkip(MISSING_TABLE_CACHE_KEY);

        // 1. Primary ultra-fast DB query (~40-80ms): trigger-maintained corpus_leaderboard_stats
        if (!skipTable) {
          const tableRes = await supabase
            .from('corpus_leaderboard_stats')
            .select(
              'user_id, display_name, avatar_url, position_title, active_count, training_count, completed_count, qc_passed_count, total_size_bytes, last_upload_at, updated_at'
            )
            .gt('active_count', 0)
            .order('active_count', { ascending: false })
            .order('completed_count', { ascending: false })
            .order('total_size_bytes', { ascending: false });

          if (!tableRes.error && Array.isArray(tableRes.data)) {
            writeCachedCapabilitySkip(MISSING_TABLE_CACHE_KEY, false);
            const normalized = normalizeLeaderboardRows(tableRes.data as Partial<CorpusLeaderboardRow>[]);
            setRows(normalized);
            writeLeaderboardCache(normalized);
            setIsFallbackScopedMine(false);
            setLastSyncedAt(new Date().toISOString());
            return;
          }

          if (isMissingLeaderboardRelationError(tableRes.error)) {
            writeCachedCapabilitySkip(MISSING_TABLE_CACHE_KEY, true);
          }
        }

        // 2. Fast Edge / parallel fallback (zero retries, never stalls on undeployed GET generation_plan)
        const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
        const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
        const accessToken = session?.access_token;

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
                setRows(mapped);
                writeLeaderboardCache(mapped);
                setIsFallbackScopedMine(false);
                setLastSyncedAt(new Date().toISOString());
                return;
              }
            }
          }
        } else {
          // Non-admin Contributor: race Edge ?action=leaderboard (skipped if known-missing) in parallel with own uploads
          const skipEdge = !forceProbe && readCachedCapabilitySkip(MISSING_EDGE_CACHE_KEY);
          const edgePromise =
            !skipEdge && supabaseUrl && anonKey && accessToken
              ? fetchWithNetworkRetry(
                  `${supabaseUrl}/functions/v1/corpus-upload?action=leaderboard`,
                  {
                    headers: {
                      Authorization: `Bearer ${accessToken}`,
                      apikey: anonKey,
                    },
                  },
                  { retries: 0, timeoutMs: 2500 }
                ).catch(() => null)
              : Promise.resolve(null);

          const [lbResp, ownFallback] = await Promise.all([edgePromise, fetchOwnFallbackRows()]);

          if (lbResp?.ok) {
            const payload = (await lbResp.json().catch(() => ({}))) as {
              code?: string;
              entries?: Partial<CorpusLeaderboardRow>[];
            };
            if (Array.isArray(payload.entries)) {
              writeCachedCapabilitySkip(MISSING_EDGE_CACHE_KEY, false);
              const normalized = normalizeLeaderboardRows(payload.entries);
              setRows(normalized);
              writeLeaderboardCache(normalized);
              setIsFallbackScopedMine(false);
              setLastSyncedAt(new Date().toISOString());
              return;
            }
            if (payload.code === 'generation_plan' || payload.code === 'index_incomplete') {
              writeCachedCapabilitySkip(MISSING_EDGE_CACHE_KEY, true);
            }
          } else if (lbResp && !lbResp.ok) {
            writeCachedCapabilitySkip(MISSING_EDGE_CACHE_KEY, true);
          }

          if (ownFallback) {
            setRows(ownFallback);
            setIsFallbackScopedMine(true);
            setLastSyncedAt(new Date().toISOString());
            return;
          }
        }
      } catch {
        // Keep cached rows without disrupting the Training workspace
      } finally {
        fetchInFlightRef.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [fetchOwnFallbackRows, isAdmin, session?.access_token]
  );

  useEffect(() => {
    void loadLeaderboard(rows.length > 0, refreshTrigger > 0);
  }, [loadLeaderboard, refreshTrigger]);

  // Live Supabase Realtime subscription for instant updates (<1ms on table delta)
  useEffect(() => {
    const channel = supabase
      .channel('corpus-live-leaderboard-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'corpus_leaderboard_stats' },
        (payload) => {
          const eventType = payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE';
          setRows((prev) => {
            const next = applyLeaderboardRealtimeEvent(prev, {
              eventType,
              newRow: (payload.new ?? null) as Partial<CorpusLeaderboardRow> | null,
              oldRow: (payload.old ?? null) as { user_id?: string | null } | null,
            });
            writeLeaderboardCache(next);
            return next;
          });
          setLoading(false);
          setIsFallbackScopedMine(false);
          setLastSyncedAt(new Date().toISOString());
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'corpus_uploads' },
        () => {
          if (debounceTimerRef.current) {
            window.clearTimeout(debounceTimerRef.current);
          }
          debounceTimerRef.current = window.setTimeout(() => {
            void loadLeaderboard(true, false);
          }, 50);
        }
      )
      .subscribe((status) => {
        setRealtimeConnected(status === 'SUBSCRIBED');
      });

    return () => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
      void supabase.removeChannel(channel);
    };
  }, [loadLeaderboard]);

  const summary = useMemo(
    () => rankLeaderboardEntries(rows, currentUserId),
    [rows, currentUserId]
  );

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return summary.entries;
    return summary.entries.filter(
      (entry) =>
        entry.display_name.toLowerCase().includes(q) ||
        String(entry.position_title || '').toLowerCase().includes(q)
    );
  }, [summary.entries, searchQuery]);

  const visibleEntries = useMemo(() => {
    if (showAll || searchQuery.trim()) return filteredEntries;
    return filteredEntries.slice(0, 10);
  }, [filteredEntries, searchQuery, showAll]);

  const podiumEntries = useMemo(() => {
    if (searchQuery.trim() || summary.entries.length < 2) return [];
    return summary.entries.slice(0, 3);
  }, [searchQuery, summary.entries]);

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden min-w-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4 border-b border-zinc-200">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl border border-zinc-200 bg-[#FAFAFA] flex items-center justify-center shrink-0">
            <Trophy className="w-4 h-4 text-black" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[15px] font-bold tracking-tight text-black">
                Live Corpus Leaderboard
              </h2>
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-[#FAFAFA] px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase text-black"
                title={realtimeConnected ? 'Realtime sync connected' : 'Syncing leaderboard'}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-black animate-pulse" />
                LIVE
              </span>
            </div>
            <p className="text-[12px] text-zinc-500 mt-0.5 truncate">
              Team corpus contributions and total dataset output updated in real time.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] text-zinc-400 tabular-nums hidden sm:inline">
            {formatUpdatedClock(lastSyncedAt)}
          </span>
          <button
            type="button"
            onClick={() => void loadLeaderboard(false, true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:border-black hover:bg-[#FAFAFA] text-xs font-medium text-black transition-colors cursor-pointer disabled:opacity-50"
            title="Refresh leaderboard"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {/* Top KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {/* Dark Highlight Total Card */}
          <div className="rounded-xl border border-black bg-[#09090B] text-white p-4 min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-zinc-400">
              Total Corpus Generated
            </div>
            <div className="mt-2 text-2xl sm:text-[28px] font-bold tracking-tight tabular-nums leading-none">
              {loading && summary.totalArchives === 0 ? '—' : summary.totalArchives.toLocaleString()}
            </div>
            <div className="mt-2 text-[11px] text-zinc-400 tabular-nums truncate">
              {summary.contributorCount} {summary.contributorCount === 1 ? 'contributor' : 'contributors'} •{' '}
              {formatLeaderboardBytes(summary.totalBytes)}
            </div>
          </div>

          {/* Leader Card */}
          <div className="rounded-xl border border-zinc-200 bg-[#FAFAFA] p-4 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
                Top Contributor
              </span>
              {summary.topEntry && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border border-zinc-300 bg-white text-black">
                  #1
                </span>
              )}
            </div>
            <div className="mt-2 text-base font-bold text-black truncate">
              {summary.topEntry ? summary.topEntry.display_name : loading ? '—' : 'No uploads yet'}
            </div>
            <div className="mt-1.5 text-[11px] text-zinc-500 tabular-nums truncate">
              {summary.topEntry
                ? `${summary.topEntry.active_count.toLocaleString()} archives (${summary.topEntry.sharePct}% of team)`
                : 'Waiting for first archive'}
            </div>
          </div>

          {/* Current User Standing / Admin Oversight Card */}
          <div className="rounded-xl border border-zinc-200 bg-white p-4 min-w-0">
            {isAdmin ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
                    Admin Oversight
                  </span>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border border-zinc-300 bg-[#FAFAFA] text-black">
                    Unranked
                  </span>
                </div>
                <div className="mt-2 text-base font-bold text-black truncate">
                  Contributors Only
                </div>
                <div className="mt-1.5 text-[11px] text-zinc-500 truncate">
                  Admins are excluded from leaderboard rankings
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
                    Your Standing
                  </span>
                  {summary.currentUserEntry && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#09090B] text-white tabular-nums">
                      #{summary.currentUserEntry.rank}
                    </span>
                  )}
                </div>
                <div className="mt-2 text-base font-bold text-black tabular-nums truncate">
                  {summary.currentUserEntry
                    ? `${summary.currentUserEntry.active_count.toLocaleString()} archives`
                    : loading
                      ? '—'
                      : '0 archives yet'}
                </div>
                <div className="mt-1.5 text-[11px] text-zinc-500 tabular-nums truncate">
                  {summary.currentUserEntry
                    ? `${summary.currentUserEntry.sharePct}% share • ${formatLeaderboardBytes(
                        summary.currentUserEntry.total_size_bytes
                      )}`
                    : 'Upload an archive above to enter rankings'}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Optional Top 3 Spotlight Cards */}
        {podiumEntries.length >= 2 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {podiumEntries.map((entry) => {
              const isFirst = entry.rank === 1;
              return (
                <div
                  key={entry.user_id}
                  className={`rounded-xl border p-3.5 transition-colors min-w-0 ${
                    isFirst
                      ? 'border-black bg-[#FAFAFA]'
                      : 'border-zinc-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
                        isFirst
                          ? 'bg-[#09090B] text-white'
                          : 'bg-zinc-100 text-black border border-zinc-200'
                      }`}
                    >
                      <Award className="w-3 h-3" />
                      #{entry.rank}
                    </span>
                    <span className="text-[11px] font-medium text-zinc-500 tabular-nums">
                      {entry.sharePct}% share
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar
                      name={entry.display_name}
                      avatarUrl={entry.avatar_url}
                      size="sm"
                      tone={isFirst ? 'dark' : 'light'}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[13px] font-semibold text-black truncate">
                          {entry.display_name}
                        </span>
                        {entry.isCurrentUser && (
                          <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded border border-zinc-300 bg-white text-black">
                            You
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-zinc-500 truncate">
                        {entry.position_title || 'Contributor'}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-zinc-200/80 flex items-baseline justify-between gap-2">
                    <span className="text-lg font-bold text-black tabular-nums">
                      {entry.active_count.toLocaleString()}
                      <span className="ml-1 text-[11px] font-normal text-zinc-500">archives</span>
                    </span>
                    <span className="text-[11px] text-zinc-500 tabular-nums">
                      {formatLeaderboardBytes(entry.total_size_bytes)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Ranked Standings List */}
        <div className="rounded-xl border border-zinc-200 overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-4 py-3 bg-[#FAFAFA] border-b border-zinc-200">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
                Contributor Standings
              </span>
              <span className="text-[11px] text-zinc-400 tabular-nums">
                ({filteredEntries.length})
              </span>
            </div>

            {summary.entries.length > 4 && (
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search contributor..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-zinc-200 rounded-lg text-black placeholder:text-zinc-400 focus:outline-none focus:border-black"
                />
              </div>
            )}
          </div>

          {loading && summary.entries.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-zinc-500">
              Loading live leaderboard...
            </div>
          ) : visibleEntries.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-zinc-500">
              {searchQuery.trim()
                ? 'No contributors match that search.'
                : 'No corpus archives uploaded yet. Upload your first archive above to appear here live.'}
            </div>
          ) : (
            <div className="divide-y divide-zinc-100">
              {visibleEntries.map((entry) => (
                <div
                  key={entry.user_id}
                  className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors ${
                    entry.isCurrentUser ? 'bg-[#FAFAFA]' : 'bg-white hover:bg-[#FAFAFA]/70'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-bold tabular-nums shrink-0 ${
                        entry.rank === 1
                          ? 'bg-[#09090B] text-white'
                          : entry.rank <= 3
                            ? 'bg-zinc-200 text-black'
                            : 'bg-zinc-100 text-zinc-600'
                      }`}
                    >
                      {entry.rank}
                    </div>

                    <UserAvatar
                      name={entry.display_name}
                      avatarUrl={entry.avatar_url}
                      size="sm"
                      tone={entry.rank === 1 ? 'dark' : 'light'}
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[13px] font-semibold text-black truncate">
                          {entry.display_name}
                        </span>
                        {entry.isCurrentUser && (
                          <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-black text-white">
                            You
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-zinc-500 truncate">
                        {entry.position_title || 'Contributor'}
                      </div>
                    </div>
                  </div>

                  {/* Proportional Progress Bar */}
                  <div className="hidden sm:flex items-center gap-2.5 w-36 md:w-48 shrink-0">
                    <div className="flex-1 h-1.5 rounded-full bg-zinc-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-black transition-all duration-300"
                        style={{ width: `${entry.barPct}%` }}
                      />
                    </div>
                    <span className="w-10 text-right text-[11px] text-zinc-500 tabular-nums shrink-0">
                      {entry.sharePct}%
                    </span>
                  </div>

                  {/* Count & Size */}
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold text-black tabular-nums">
                      {entry.active_count.toLocaleString()}
                    </div>
                    <div className="text-[10px] text-zinc-500 tabular-nums">
                      {formatLeaderboardBytes(entry.total_size_bytes)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {filteredEntries.length > 10 && !searchQuery.trim() && (
            <div className="px-4 py-2.5 bg-[#FAFAFA] border-t border-zinc-200 flex justify-center">
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className="text-xs font-semibold text-black hover:underline cursor-pointer"
              >
                {showAll
                  ? 'Show top 10'
                  : `Show all ${filteredEntries.length} contributors`}
              </button>
            </div>
          )}
        </div>

        {isFallbackScopedMine && (
          <p className="text-[11px] text-zinc-500">
            Showing your contributions while team-wide leaderboard database migration finishes syncing.
          </p>
        )}
      </div>
    </div>
  );
};
