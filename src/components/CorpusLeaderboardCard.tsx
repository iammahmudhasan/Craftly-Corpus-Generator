import React, { useState } from 'react';
import { Award, Crown, Medal, RefreshCw, Search, Trophy } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { UserAvatar } from './UserAvatar';
import {
  formatLeaderboardBytes,
  subscribeContributorsLeaderboardSync,
} from '../lib/workspaceLeaderboard';
import {
  MemberQualityPanel,
  formatUpdatedClock,
  seedInitialLeaderboardRows,
  useCorpusLeaderboardController,
} from '../features/leaderboard';

interface CorpusLeaderboardCardProps {
  isAdmin: boolean;
  currentUserId: string | null;
  currentUserName?: string | null;
  refreshTrigger?: number;
}

export const CorpusLeaderboardCard: React.FC<CorpusLeaderboardCardProps> = ({
  isAdmin,
  currentUserId,
  currentUserName,
  refreshTrigger = 0,
}) => {
  const isCeo = Boolean(useAuth().profile?.is_ceo);
  const [showScores, setShowScores] = useState(false);
  const {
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
  } = useCorpusLeaderboardController({
    isAdmin,
    currentUserId,
    currentUserName,
    refreshTrigger,
    statsTable: 'corpus_leaderboard_stats',
    edgeAction: 'action=leaderboard',
    seedInitialRows: seedInitialLeaderboardRows,
    subscribeSync: subscribeContributorsLeaderboardSync,
  });

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden min-w-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4 border-b border-zinc-200">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl border border-zinc-200 bg-paper flex items-center justify-center shrink-0">
            <Trophy className="w-4 h-4 text-black" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold tracking-tight text-black">
              Live Corpus Leaderboard
            </h2>
            <p className="text-[12px] text-zinc-500 mt-0.5 truncate">
              Team corpus contributions and total dataset output updated in real time.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isCeo && (
            <div className="inline-flex rounded-lg border border-zinc-200 p-0.5" role="group" aria-label="Leaderboard view">
              {[false, true].map((scores) => (
                <button
                  key={String(scores)}
                  type="button"
                  aria-pressed={showScores === scores}
                  onClick={() => setShowScores(scores)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${showScores === scores ? 'bg-ink text-white' : 'text-zinc-500 hover:text-black'}`}
                >
                  {scores ? 'Score' : 'Uploads'}
                </button>
              ))}
            </div>
          )}
          <span className="text-[11px] text-zinc-500 tabular-nums hidden sm:inline">
            {formatUpdatedClock(lastSyncedAt)}
          </span>
          <button
            type="button"
            onClick={() => void loadLeaderboard(false, true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:border-black hover:bg-paper text-xs font-medium text-black transition-colors cursor-pointer disabled:opacity-50"
            title="Refresh leaderboard"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {isCeo && showScores ? <MemberQualityPanel /> : <div className="p-5 space-y-5">
        {/* Total Corpus Generated Summary Card */}
        <div className="theme-fixed rounded-xl border border-black bg-ink dark:bg-[#1c1c20] text-white px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-zinc-400">
              Total Corpus Generated
            </div>
            <div className="mt-1.5 text-2xl sm:text-[30px] font-bold tracking-tight tabular-nums leading-none">
              {loading && summary.totalArchives === 0 ? '—' : summary.totalArchives.toLocaleString()}
            </div>
          </div>
          <div className="text-xs text-zinc-400 tabular-nums sm:text-right">
            {summary.contributorCount} {summary.contributorCount === 1 ? 'member' : 'members'} •{' '}
            {formatLeaderboardBytes(summary.totalBytes)}
          </div>
        </div>

        {/* Ranked Standings List */}
        <div className="rounded-xl border border-zinc-200 overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-4 py-3 bg-paper border-b border-zinc-200">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
                Member Standings
              </span>
              <span className="text-[11px] text-zinc-500 tabular-nums">
                ({filteredEntries.length})
              </span>
            </div>

            {summary.entries.length > 4 && (
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search contributor..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-zinc-200 rounded-lg text-black placeholder:text-zinc-500 focus:outline-none focus:border-black"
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
                ? 'No members match that search.'
                : 'No corpus archives uploaded yet. Upload your first archive above to appear here live.'}
            </div>
          ) : (
            <div className="divide-y divide-zinc-100">
              {visibleEntries.map((entry) => (
                <div
                  key={entry.user_id}
                  className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors ${
                    entry.rank === 1
                      ? 'bg-paper'
                      : entry.isCurrentUser
                        ? 'bg-paper/80'
                        : 'bg-white hover:bg-paper/70'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-14 shrink-0 flex items-center justify-start">
                      {entry.rank === 1 ? (
                        <span
                          className="inline-flex items-center gap-1 px-2.5 h-7 rounded-full bg-ink text-white text-[11px] font-bold tracking-tight tabular-nums ring-2 ring-black/10"
                          title="1st Place"
                        >
                          <Crown className="w-3 h-3 shrink-0" />
                          <span>1</span>
                        </span>
                      ) : entry.rank === 2 ? (
                        <span
                          className="inline-flex items-center gap-1 px-2.5 h-7 rounded-full border-[1.5px] border-zinc-400 bg-zinc-100 text-black text-[11px] font-bold tracking-tight tabular-nums"
                          title="2nd Place"
                        >
                          <Award className="w-3 h-3 shrink-0" />
                          <span>2</span>
                        </span>
                      ) : entry.rank === 3 ? (
                        <span
                          className="inline-flex items-center gap-1 px-2.5 h-7 rounded-full border border-zinc-300 bg-white text-zinc-900 text-[11px] font-bold tracking-tight tabular-nums"
                          title="3rd Place"
                        >
                          <Medal className="w-3 h-3 shrink-0" />
                          <span>3</span>
                        </span>
                      ) : (
                        <span className="w-7 h-7 rounded-lg bg-zinc-50 border border-zinc-200/70 text-zinc-500 inline-flex items-center justify-center text-[11px] font-semibold tabular-nums">
                          {entry.rank}
                        </span>
                      )}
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
                        {entry.position_title || 'Member'}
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
            <div className="px-4 py-2.5 bg-paper border-t border-zinc-200 flex justify-center">
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className="text-xs font-semibold text-black hover:underline cursor-pointer"
              >
                {showAll
                  ? 'Show top 10'
                  : `Show all ${filteredEntries.length} members`}
              </button>
            </div>
          )}
        </div>

        {isFallbackScopedMine && (
          <p className="text-[11px] text-zinc-500">
            Showing your contributions while team-wide leaderboard database migration finishes syncing.
          </p>
        )}
      </div>}
    </div>
  );
};
