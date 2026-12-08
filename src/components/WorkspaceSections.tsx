import React from 'react';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Database,
  FileArchive,
  TrendingUp,
} from 'lucide-react';
import {
  buildAttendanceSummary,
  buildPerformanceMetrics,
  type WorkspaceSection,
  type WorkspaceUploadSummaryRow,
} from '../lib/workspaceNav';

interface SharedSectionProps {
  rows: WorkspaceUploadSummaryRow[];
  totalCount: number;
  loading: boolean;
  isAdmin: boolean;
  isResolvingProfile: boolean;
  adminFilterMineOnly: boolean;
  displayName: string;
  onNavigateSection: (section: WorkspaceSection) => void;
}

function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatRowDisplayFilename(
  row: WorkspaceUploadSummaryRow,
  isAdmin: boolean,
  adminFilterMineOnly: boolean
): string {
  if (isAdmin && !adminFilterMineOnly && typeof row.corpus_seq === 'number' && row.corpus_seq > 0) {
    return `corpus_${String(row.corpus_seq).padStart(6, '0')}.zip`;
  }
  return row.original_filename || 'corpus.zip';
}

export const HomeSection: React.FC<SharedSectionProps> = ({
  rows,
  totalCount,
  loading,
  isAdmin,
  isResolvingProfile,
  adminFilterMineOnly,
  displayName,
  onNavigateSection,
}) => {
  const metrics = buildPerformanceMetrics(rows);
  const attendance = buildAttendanceSummary(rows, { days: 30 });
  const recentRows = rows.slice(0, 5);
  const displayTotal = totalCount > 0 ? totalCount : metrics.totalActive;

  return (
    <div className="space-y-6">
      {/* Monochrome Welcome Header Card (no dark or colorful promotional banner) */}
      <div className="p-6 rounded-xl bg-[#FAFAFA] border border-zinc-200 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-black truncate">
              {isResolvingProfile ? 'Welcome back' : `Welcome back, ${displayName}`}
            </h1>
            {isResolvingProfile ? (
              <span className="px-2.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider bg-zinc-100 text-zinc-500 border border-zinc-200 shrink-0 whitespace-nowrap animate-pulse">
                ...
              </span>
            ) : isAdmin ? (
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider bg-black text-white shrink-0 whitespace-nowrap">
                Admin Mode
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider bg-white text-black border border-zinc-300 shrink-0 whitespace-nowrap">
                Contributor
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-600 mt-1 max-w-2xl leading-relaxed">
            {isResolvingProfile
              ? 'Syncing workspace permissions...'
              : isAdmin
              ? 'Monitor all contributor corpus archives, review queue pipeline status, and manage training exports.'
              : 'Upload corpus archives cleanly and track your submission cadence, quality status, and completion metrics.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateSection('corpus')}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-black text-white text-xs font-semibold hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Database className="w-3.5 h-3.5 shrink-0" />
          <span>Open Corpus</span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
        </button>
      </div>

      {/* Monochrome Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-white border border-zinc-200 shadow-xs">
          <p className="text-xs font-medium text-zinc-500">Active Archives</p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight text-black tabular-nums">
            {loading ? '—' : displayTotal.toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">Contiguous 1..N sequence</p>
        </div>

        <div className="p-4 rounded-xl bg-white border border-zinc-200 shadow-xs">
          <p className="text-xs font-medium text-zinc-500">Last 7 Days</p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight text-black tabular-nums">
            {loading ? '—' : metrics.last7DaysCount.toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">Recent window submissions</p>
        </div>

        <div className="p-4 rounded-xl bg-white border border-zinc-200 shadow-xs">
          <p className="text-xs font-medium text-zinc-500">30-Day Active Days</p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight text-black tabular-nums">
            {loading ? '—' : `${attendance.activeDaysCount} / 30`}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            Streak: {attendance.currentStreakDays} day{attendance.currentStreakDays === 1 ? '' : 's'}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white border border-zinc-200 shadow-xs">
          <p className="text-xs font-medium text-zinc-500">Completed</p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight text-black tabular-nums">
            {loading ? '—' : `${metrics.completionRatePct}%`}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            {metrics.completedCount.toLocaleString()} completed in sampled window
          </p>
        </div>
      </div>

      {/* Recent Corpus Submissions Table */}
      <div className="rounded-xl border border-zinc-200 bg-white shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-200 bg-[#FAFAFA] flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-black">Recent Corpus Activity</h2>
            <p className="text-xs text-zinc-500">Latest canonical archives in your active scope</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateSection('corpus')}
            className="text-xs font-medium text-zinc-700 hover:text-black underline underline-offset-4 cursor-pointer whitespace-nowrap"
          >
            View all in Corpus
          </button>
        </div>

        {loading && recentRows.length === 0 ? (
          <div className="p-6 text-xs text-zinc-500">Loading recent activity...</div>
        ) : recentRows.length === 0 ? (
          <div className="p-6 text-xs text-zinc-500">
            No corpus archives uploaded yet. Switch to Corpus to upload your first ZIP.
          </div>
        ) : (
          <div className="divide-y divide-zinc-100">
            {recentRows.map((row) => (
              <div
                key={row.id}
                className="px-5 py-3 flex items-center justify-between gap-4 hover:bg-zinc-50/70 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FileArchive className="w-4 h-4 text-zinc-500 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-black truncate">
                      {formatRowDisplayFilename(row, isAdmin, adminFilterMineOnly)}
                    </p>
                    <p className="text-[11px] text-zinc-500 tabular-nums">
                      {new Date(row.created_at).toLocaleString()}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-xs text-zinc-600 tabular-nums">
                    {formatBytesCompact(row.file_size_bytes)}
                  </span>
                  <span className="px-2 py-0.5 rounded border border-zinc-200 bg-[#FAFAFA] text-[11px] font-medium text-zinc-800 capitalize">
                    {row.status || 'queued'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const AttendanceSection: React.FC<SharedSectionProps> = ({ rows, loading }) => {
  const [windowDays, setWindowDays] = React.useState<7 | 30>(30);
  const summary = buildAttendanceSummary(rows, { days: windowDays });
  const nonZeroDays = [...summary.buckets].filter((b) => b.count > 0).reverse();

  return (
    <div className="space-y-6">
      <div className="p-5 rounded-xl bg-[#FAFAFA] border border-zinc-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-black">Attendance</h1>
          <p className="text-xs text-zinc-600 mt-0.5">
            Daily submission presence and active contribution streak derived from corpus uploads.
          </p>
        </div>
        <div className="inline-flex items-center p-0.5 rounded-lg border border-zinc-200 bg-white self-start sm:self-auto">
          {([7, 30] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => setWindowDays(days)}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                windowDays === days ? 'bg-black text-white' : 'text-zinc-600 hover:text-black'
              }`}
            >
              {days} Days
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl bg-white border border-zinc-200 shadow-xs">
          <p className="text-xs font-medium text-zinc-500">Active Days</p>
          <p className="mt-1.5 text-2xl font-bold text-black tabular-nums">
            {loading ? '—' : `${summary.activeDaysCount} / ${summary.daysWindow}`}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white border border-zinc-200 shadow-xs">
          <p className="text-xs font-medium text-zinc-500">Current Streak</p>
          <p className="mt-1.5 text-2xl font-bold text-black tabular-nums">
            {loading ? '—' : `${summary.currentStreakDays}d`}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white border border-zinc-200 shadow-xs">
          <p className="text-xs font-medium text-zinc-500">Window Submissions</p>
          <p className="mt-1.5 text-2xl font-bold text-black tabular-nums">
            {loading ? '—' : summary.totalSubmissions.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Monochrome Activity Grid */}
      <div className="p-5 rounded-xl bg-white border border-zinc-200 shadow-xs">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-black" />
            <h2 className="text-sm font-semibold text-black">
              Daily Presence Matrix ({windowDays}d)
            </h2>
          </div>
          <span className="text-[11px] text-zinc-500">White = 0 · Gray = Active · Black = 5+</span>
        </div>

        <div className="grid grid-cols-7 sm:grid-cols-10 gap-1.5">
          {summary.buckets.map((bucket) => {
            const tone =
              bucket.count === 0
                ? 'bg-zinc-50 border-zinc-200 text-zinc-400'
                : bucket.count >= 5
                ? 'bg-black border-black text-white'
                : 'bg-zinc-300 border-zinc-400 text-black';
            return (
              <div
                key={bucket.dateKey}
                title={`${bucket.dateKey}: ${bucket.count} submission(s)`}
                className={`h-9 rounded-md border flex flex-col items-center justify-center text-[10px] font-medium tabular-nums ${tone}`}
              >
                <span>{bucket.dateKey.slice(8)}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border border-zinc-200 bg-white shadow-xs overflow-hidden">
        <div className="px-5 py-3 border-b border-zinc-200 bg-[#FAFAFA]">
          <h2 className="text-sm font-semibold text-black">Active Days Log</h2>
        </div>
        {nonZeroDays.length === 0 ? (
          <div className="p-5 text-xs text-zinc-500">No submissions recorded in this window.</div>
        ) : (
          <div className="divide-y divide-zinc-100">
            {nonZeroDays.slice(0, 12).map((day) => (
              <div key={day.dateKey} className="px-5 py-2.5 flex items-center justify-between text-xs">
                <span className="font-medium text-black tabular-nums">{day.dateKey}</span>
                <div className="flex items-center gap-4 text-zinc-600 tabular-nums">
                  <span>{day.count} archive{day.count === 1 ? '' : 's'}</span>
                  <span>{formatBytesCompact(day.totalBytes)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const TasksSection: React.FC<SharedSectionProps> = ({
  rows,
  loading,
  onNavigateSection,
}) => {
  const metrics = buildPerformanceMetrics(rows);
  const taskCards = [
    {
      label: 'Queued Archives Ready for Review or Training',
      count: metrics.queuedCount,
      status: metrics.queuedCount > 0 ? 'Pending' : 'Clear',
      actionLabel: 'Manage Queue in Corpus',
    },
    {
      label: 'Archives Flagged Needs Fix',
      count: metrics.needsFixCount,
      status: metrics.needsFixCount > 0 ? 'Action Needed' : 'Clear',
      actionLabel: 'Inspect Quality Tab',
    },
    {
      label: 'In Quality Check Review',
      count: metrics.qualityCheckCount,
      status: metrics.qualityCheckCount > 0 ? 'In Review' : 'Clear',
      actionLabel: 'Open Quality Queue',
    },
    {
      label: 'Currently In Training Pipeline',
      count: metrics.inTrainingCount,
      status: metrics.inTrainingCount > 0 ? 'Active' : 'Idle',
      actionLabel: 'View Training Tab',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="p-5 rounded-xl bg-[#FAFAFA] border border-zinc-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-black">Tasks</h1>
          <p className="text-xs text-zinc-600 mt-0.5">
            Live workflow items across queued uploads, quality checks, and training batches.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigateSection('corpus')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 bg-white hover:border-black text-xs font-semibold text-black self-start sm:self-auto cursor-pointer"
        >
          <span>Go to Corpus Controls</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="rounded-xl border border-zinc-200 bg-white divide-y divide-zinc-100 shadow-xs">
        {taskCards.map((item) => (
          <div
            key={item.label}
            className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          >
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              {item.count === 0 ? (
                <CheckCircle2 className="w-4 h-4 text-black shrink-0 mt-0.5 sm:mt-0" />
              ) : (
                <Clock className="w-4 h-4 text-zinc-600 shrink-0 mt-0.5 sm:mt-0" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-black">{item.label}</p>
                <p className="text-xs text-zinc-500 tabular-nums mt-0.5">
                  {loading ? 'Checking...' : `${item.count.toLocaleString()} item(s) · ${item.status}`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection('corpus')}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-[#FAFAFA] hover:border-black hover:bg-white text-xs font-medium text-black whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
            >
              {item.actionLabel}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

export const PerformanceSection: React.FC<SharedSectionProps> = ({
  rows,
  totalCount,
  loading,
}) => {
  const metrics = buildPerformanceMetrics(rows);
  const displayTotal = totalCount > 0 ? totalCount : metrics.totalActive;
  const distribution = [
    { label: 'Completed', count: metrics.completedCount, barClass: 'bg-black' },
    { label: 'In Training', count: metrics.inTrainingCount, barClass: 'bg-zinc-600' },
    { label: 'Queued', count: metrics.queuedCount, barClass: 'bg-zinc-400' },
  ];
  const sampleBase = Math.max(metrics.totalActive, 1);

  return (
    <div className="space-y-6">
      <div className="p-5 rounded-xl bg-[#FAFAFA] border border-zinc-200">
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-black" />
          <h1 className="text-xl font-bold tracking-tight text-black">Performance</h1>
        </div>
        <p className="text-xs text-zinc-600 mt-0.5">
          Neutral monochrome breakdown of archive volume, average payload size, and pipeline completion.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-white border border-zinc-200 shadow-xs">
          <p className="text-xs font-medium text-zinc-500">Total Corpus Items</p>
          <p className="mt-1.5 text-2xl font-bold text-black tabular-nums">
            {loading ? '—' : displayTotal.toLocaleString()}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white border border-zinc-200 shadow-xs">
          <p className="text-xs font-medium text-zinc-500">Sampled Volume</p>
          <p className="mt-1.5 text-2xl font-bold text-black tabular-nums">
            {loading ? '—' : formatBytesCompact(metrics.totalBytes)}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white border border-zinc-200 shadow-xs">
          <p className="text-xs font-medium text-zinc-500">Avg Archive Size</p>
          <p className="mt-1.5 text-2xl font-bold text-black tabular-nums">
            {loading ? '—' : formatBytesCompact(metrics.avgBytes)}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white border border-zinc-200 shadow-xs">
          <p className="text-xs font-medium text-zinc-500">Completion Ratio</p>
          <p className="mt-1.5 text-2xl font-bold text-black tabular-nums">
            {loading ? '—' : `${metrics.completionRatePct}%`}
          </p>
        </div>
      </div>

      <div className="p-5 rounded-xl bg-white border border-zinc-200 shadow-xs space-y-4">
        <h2 className="text-sm font-semibold text-black">Pipeline Distribution</h2>
        {distribution.map((row) => {
          const pct = Math.round((row.count / sampleBase) * 100);
          return (
            <div key={row.label} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-800">{row.label}</span>
                <span className="text-zinc-600 tabular-nums">
                  {row.count.toLocaleString()} ({pct}%)
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-zinc-100 overflow-hidden">
                <div
                  className={`h-full rounded-full ${row.barClass}`}
                  style={{ width: `${Math.min(100, Math.max(pct, row.count > 0 ? 2 : 0))}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
