import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  rankLeaderboardEntries,
  type CorpusLeaderboardRow,
} from '../../lib/workspaceLeaderboard';
import { filterLeaderboardEntries } from './leaderboard.model';
import { fetchLeaderboardData, subscribeLeaderboardChanges, writeLeaderboardCache } from './leaderboard.service';
import type { UseCorpusLeaderboardParams } from './leaderboard.types';

/** Controller hook managing live leaderboard fetching, realtime updates, and filtering. */
export function useCorpusLeaderboardController({
  isAdmin,
  currentUserId,
  currentUserName,
  refreshTrigger = 0,
  statsTable,
  edgeAction,
  seedInitialRows,
  subscribeSync,
}: UseCorpusLeaderboardParams) {
  const { session } = useAuth();
  const [rows, setRows] = useState<CorpusLeaderboardRow[]>(() =>
    seedInitialRows(currentUserId, isAdmin)
  );
  const [loading, setLoading] = useState<boolean>(
    () => seedInitialRows(currentUserId, isAdmin).length === 0
  );
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isFallbackScopedMine, setIsFallbackScopedMine] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const fetchInFlightRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);

  // Instant 0ms bridge: mirror contributor stats whenever UploadsTable loads or refreshes
  useEffect(() => {
    return subscribeSync((syncedRows) => {
      setRows((prev) => {
        // Keep richer DB stats if table is already available
        if (
          prev.some(
            (r) => r.training_count > 0 || r.completed_count > 0 || r.qc_passed_count > 0
          )
        ) {
          return prev;
        }
        writeLeaderboardCache(syncedRows);
        return syncedRows;
      });
      setLoading(false);
      setIsFallbackScopedMine(false);
      setLastSyncedAt(new Date().toISOString());
    });
  }, [subscribeSync]);

  const loadLeaderboard = useCallback(
    async (silent = false, forceProbe = false) => {
      if (fetchInFlightRef.current) return;
      fetchInFlightRef.current = true;
      if (!silent) {
        setRefreshing(true);
      }

      try {
        const result = await fetchLeaderboardData({
          isAdmin,
          currentUserId,
          currentUserName,
          accessToken: session?.access_token,
          forceProbe,
          statsTable,
          edgeAction,
        });
        if (result) {
          setRows(result.rows);
          setIsFallbackScopedMine(result.scopedMine);
          setLastSyncedAt(new Date().toISOString());
        }
      } catch {
        // Keep cached rows without disrupting the Training workspace
      } finally {
        fetchInFlightRef.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [currentUserId, currentUserName, edgeAction, isAdmin, session?.access_token, statsTable]
  );

  useEffect(() => {
    void loadLeaderboard(rows.length > 0, refreshTrigger > 0);
  }, [loadLeaderboard, refreshTrigger]);

  // Change polling (no realtime fan-out): reload when the corpus change marker moves.
  useEffect(() => {
    const unsubscribe = subscribeLeaderboardChanges({
      onChanged: () => {
        if (debounceTimerRef.current) {
          window.clearTimeout(debounceTimerRef.current);
        }
        debounceTimerRef.current = window.setTimeout(() => {
          void loadLeaderboard(true, false);
        }, 500);
      },
    });

    return () => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
      unsubscribe();
    };
  }, [loadLeaderboard]);

  const summary = useMemo(
    () => rankLeaderboardEntries(rows, currentUserId),
    [rows, currentUserId]
  );

  const filteredEntries = useMemo(
    () => filterLeaderboardEntries(summary.entries, searchQuery),
    [summary.entries, searchQuery]
  );

  const visibleEntries = useMemo(() => {
    if (showAll || searchQuery.trim()) return filteredEntries;
    return filteredEntries.slice(0, 10);
  }, [filteredEntries, searchQuery, showAll]);

  return {
    loading,
    refreshing,
    lastSyncedAt,
    isFallbackScopedMine,
    searchQuery,
    setSearchQuery,
    showAll,
    setShowAll,
    loadLeaderboard,
    summary,
    filteredEntries,
    visibleEntries,
  };
}
