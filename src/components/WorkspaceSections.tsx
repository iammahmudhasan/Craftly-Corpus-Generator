import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bell,
  Bot,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileArchive,
  Headphones,
  Lock,
  MessageSquare,
  Plus,
  Search,
  Send,
  Settings,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  buildAttendanceSummary,
  buildPerformanceMetrics,
  getGreetingByHour,
  TRAINING_SUB_OPTIONS,
  type TrainingSubOption,
  type WorkspaceSection,
  type WorkspaceUploadSummaryRow,
} from '../lib/workspaceNav';
import {
  buildDepartmentAnalytics,
  buildDepartmentHandbookPdfBytes,
  buildDepartmentMembersForView,
  buildDepartmentPlaybookStoragePath,
  buildDepartmentPlaybookView,
  buildDepartmentResourcesForView,
  getDepartmentDefinition,
  normalizeDepartmentId,
  resolveDepartmentAccess,
  type DepartmentId,
  type DepartmentResourceItem,
  type DepartmentResourceType,
  type LiveDepartmentMemberRow,
  type LiveDepartmentPlaybookRow,
} from '../lib/workspaceDepartments';
import {
  applyFeedbackRealtimeEvent,
  FEEDBACK_KIND_OPTIONS,
  FEEDBACK_PRIORITY_OPTIONS,
  FEEDBACK_STATUS_OPTIONS,
  formatFeedbackStatusLabel,
  getFeedbackKindMeta,
  getFeedbackStatusBadgeClass,
  readFeedbackCache,
  sortFeedbackNewestFirst,
  validateFeedbackDraft,
  writeFeedbackCache,
  type FeedbackKind,
  type FeedbackPriority,
  type FeedbackStatus,
  type WorkspaceFeedbackItem,
} from '../lib/workspaceFeedback';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { UserProfile } from '../types/database';

export interface WorkspaceSectionSharedProps {
  rows: WorkspaceUploadSummaryRow[];
  totalCount: number;
  loading: boolean;
  isAdmin: boolean;
  isResolvingProfile: boolean;
  adminFilterMineOnly: boolean;
  displayName: string;
  roleTitle: string;
  userId?: string | null;
  userEmail?: string | null;
  profile?: UserProfile | null;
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

function buildSmoothSplinePaths(
  values: number[],
  width: number,
  height: number,
  padY = 16
): { linePath: string; areaPath: string } {
  const safeValues = values.length >= 2 ? values : [50, 50, 50, 50, 50, 50];
  const maxIdx = Math.max(1, safeValues.length - 1);
  const usableH = Math.max(20, height - padY * 2);

  const coords = safeValues.map((val, idx) => {
    const x = (idx / maxIdx) * width;
    const clamped = Math.max(0, Math.min(100, val));
    const y = padY + ((100 - clamped) / 100) * usableH;
    return { x, y };
  });

  let line = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    line += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  const area = `${line} L ${width.toFixed(2)} ${height.toFixed(2)} L 0 ${height.toFixed(2)} Z`;
  return { linePath: line, areaPath: area };
}

export const HomeSection: React.FC<WorkspaceSectionSharedProps> = ({
  rows,
  loading,
  isResolvingProfile,
  displayName,
}) => {
  const greeting = getGreetingByHour();
  const metrics = useMemo(() => buildPerformanceMetrics(rows), [rows]);
  const attendance30 = useMemo(() => buildAttendanceSummary(rows, { days: 30 }), [rows]);

  const seriesValues = useMemo(
    () => metrics.series.map((point) => point.signal),
    [metrics.series]
  );
  const svgWidth = 840;
  const svgHeight = 170;
  const { linePath, areaPath } = useMemo(
    () => buildSmoothSplinePaths(seriesValues, svgWidth, svgHeight, 18),
    [seriesValues]
  );

  const statusBullets = useMemo(() => {
    const bullets: string[] = [];
    if (attendance30.activeDaysCount >= 5) {
      bullets.push(
        `Attendance rhythm shows steady submission activity across ${attendance30.activeDaysCount} day(s).`
      );
    } else {
      bullets.push('Attendance rhythm needs more consistency.');
    }

    if (metrics.distinctTaskDays >= 5) {
      bullets.push(
        `Task evidence is verified across ${metrics.distinctTaskDays} active completion day(s).`
      );
    } else {
      bullets.push('Task evidence needs more verified days.');
    }

    if (metrics.totalActive > 0) {
      bullets.push('Workspace Training pipeline and corpus sync are active.');
    } else {
      bullets.push('Workspace modules and Training Corpus Generator are ready.');
    }
    return bullets;
  }, [attendance30.activeDaysCount, metrics.distinctTaskDays, metrics.totalActive]);

  const totalAttendanceValue = metrics.distinctActiveDays;
  const totalTaskDaysValue = metrics.distinctTaskDays;

  return (
    <div className="space-y-6">
      {/* Greeting Header matching reference 1:1 */}
      <div>
        <h1 className="text-[26px] sm:text-[30px] font-bold tracking-tight text-black leading-tight">
          {isResolvingProfile ? `${greeting}.` : `${greeting}, ${displayName}.`}
        </h1>
        <p className="mt-1.5 text-[13px] sm:text-sm text-zinc-500">
          Here is your workspace overview
        </p>
      </div>

      {/* Three Summary Metric Cards matching reference */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
        <div className="rounded-2xl border border-zinc-200/90 bg-white px-6 py-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
          <p className="text-xs font-medium text-zinc-500">Total Attendance</p>
          <p className="mt-2.5 text-3xl sm:text-[32px] font-bold tracking-tight text-black tabular-nums leading-none">
            {loading ? '—' : totalAttendanceValue.toLocaleString()}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200/90 bg-white px-6 py-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
          <p className="text-xs font-medium text-zinc-500">Total Task Days</p>
          <p className="mt-2.5 text-3xl sm:text-[32px] font-bold tracking-tight text-black tabular-nums leading-none">
            {loading ? '—' : totalTaskDaysValue.toLocaleString()}
          </p>
        </div>

        <div className="rounded-2xl border border-black bg-[#09090B] px-6 py-5 shadow-sm text-white">
          <p className="text-xs font-medium text-zinc-300">Performance Signal</p>
          <p className="mt-2.5 text-3xl sm:text-[32px] font-bold tracking-tight text-white tabular-nums leading-none">
            {loading ? '—' : `${metrics.performanceSignalPct}%`}
          </p>
        </div>
      </div>

      {/* Performance Graph Card matching reference */}
      <div className="rounded-2xl border border-zinc-200/90 bg-white p-6 sm:p-7 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <h2 className="text-sm font-bold text-black">Performance Graph</h2>

        <div className="mt-5 w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            preserveAspectRatio="none"
            className="w-full h-36 sm:h-44 block"
            role="img"
            aria-label="14-day workspace performance signal curve"
          >
            <defs>
              <linearGradient id="workspacePerfAreaFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#18181B" stopOpacity="0.06" />
                <stop offset="100%" stopColor="#18181B" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <path d={areaPath} fill="url(#workspacePerfAreaFill)" />
            <path
              d={linePath}
              fill="none"
              stroke="#09090B"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </div>

        <ul className="mt-5 space-y-2">
          {statusBullets.map((item) => (
            <li
              key={item}
              className="flex items-start gap-2.5 text-[12.5px] text-zinc-700 leading-relaxed"
            >
              <span className="mt-[7px] w-1 h-1 rounded-full bg-black shrink-0" aria-hidden="true" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

export const TrainingSectionShell: React.FC<{
  isAdmin: boolean;
  isResolvingProfile: boolean;
  adminViewMode: 'all' | 'mine';
  onAdminViewModeChange: (mode: 'all' | 'mine') => void;
  children: React.ReactNode;
}> = ({
  isAdmin,
  isResolvingProfile,
  adminViewMode,
  onAdminViewModeChange,
  children,
}) => {
  const [activeSubOption, setActiveSubOption] = useState<TrainingSubOption>('corpus-generator');

  return (
    <div className="space-y-6 min-w-0">
      {/* Training Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-black shrink-0" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
              Training
            </span>
          </div>
          <h1 className="mt-1 text-2xl sm:text-[28px] font-bold tracking-tight text-black">
            Training Workspace
          </h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Select a training module below to prepare datasets, generate corpus archives, and monitor training queues.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isResolvingProfile && isAdmin && (
            <div className="inline-flex items-center p-0.5 bg-[#F7F7F7] rounded-lg border border-zinc-200 text-xs">
              <button
                type="button"
                onClick={() => onAdminViewModeChange('all')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  adminViewMode === 'all'
                    ? 'bg-[#09090B] text-white'
                    : 'text-zinc-600 hover:text-black'
                }`}
              >
                All Uploads
              </button>
              <button
                type="button"
                onClick={() => onAdminViewModeChange('mine')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  adminViewMode === 'mine'
                    ? 'bg-[#09090B] text-white'
                    : 'text-zinc-600 hover:text-black'
                }`}
              >
                My Uploads
              </button>
            </div>
          )}

          <a
            href="/Craftly-Alphabet-R11.4-Corpus-Generator-Prompt-V22.md"
            download="Craftly-Alphabet-R11.4-Corpus-Generator-Prompt-V22.md"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 bg-white hover:border-black hover:bg-[#FAFAFA] text-xs font-medium text-black whitespace-nowrap transition-colors"
            title="Download Craftly-Alphabet-R11.4-Corpus-Generator-Prompt-V22.md"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Prompt V22 (.md)</span>
          </a>
        </div>
      </div>

      {/* Extensible Sub-Options Bar (Corpus Generator active by default) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Training modules"
          className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-xl border border-zinc-200 bg-[#F7F7F7]"
        >
          {TRAINING_SUB_OPTIONS.map((option) => {
            const isSelected = activeSubOption === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveSubOption(option.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#09090B] text-white shadow-xs'
                    : 'text-zinc-600 hover:text-black hover:bg-white'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        <span className="text-[11px] font-medium text-zinc-400">
          Additional training modules can be added here
        </span>
      </div>

      {/* Active Training Module Content */}
      {activeSubOption === 'corpus-generator' && <div className="space-y-7 min-w-0">{children}</div>}
    </div>
  );
};

export const WorkSection: React.FC<WorkspaceSectionSharedProps> = ({
  rows,
  loading,
  isAdmin,
  adminFilterMineOnly,
  onNavigateSection,
}) => {
  const [windowDays, setWindowDays] = useState<7 | 30>(30);
  const metrics = useMemo(() => buildPerformanceMetrics(rows), [rows]);
  const attendance = useMemo(
    () => buildAttendanceSummary(rows, { days: windowDays }),
    [rows, windowDays]
  );

  const taskItems = [
    {
      label: 'Queued Archives Ready for Review or Training',
      count: metrics.queuedCount,
      status: metrics.queuedCount > 0 ? 'Pending' : 'Clear',
    },
    {
      label: 'Archives Flagged Needs Fix',
      count: metrics.needsFixCount,
      status: metrics.needsFixCount > 0 ? 'Action Needed' : 'Clear',
    },
    {
      label: 'In Quality Check Review',
      count: metrics.qualityCheckCount,
      status: metrics.qualityCheckCount > 0 ? 'In Review' : 'Clear',
    },
    {
      label: 'Currently In Training Pipeline',
      count: metrics.inTrainingCount,
      status: metrics.inTrainingCount > 0 ? 'Active' : 'Idle',
    },
  ];

  const recentRows = rows.slice(0, 6);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-black shrink-0" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
              Work
            </span>
          </div>
          <h1 className="mt-1 text-2xl sm:text-[28px] font-bold tracking-tight text-black">
            Work & Daily Cadence
          </h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Active operational tasks, quality review status, and submission presence matrix.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateSection('training')}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap"
        >
          <span>Open Corpus Generator</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl border border-zinc-200 bg-white">
          <p className="text-xs font-medium text-zinc-500">Active Days ({windowDays}d)</p>
          <p className="mt-2 text-2xl font-bold text-black tabular-nums">
            {loading ? '—' : `${attendance.activeDaysCount} / ${attendance.daysWindow}`}
          </p>
        </div>
        <div className="p-5 rounded-2xl border border-zinc-200 bg-white">
          <p className="text-xs font-medium text-zinc-500">Current Streak</p>
          <p className="mt-2 text-2xl font-bold text-black tabular-nums">
            {loading ? '—' : `${attendance.currentStreakDays}d`}
          </p>
        </div>
        <div className="p-5 rounded-2xl border border-zinc-200 bg-white">
          <p className="text-xs font-medium text-zinc-500">Completion Ratio</p>
          <p className="mt-2 text-2xl font-bold text-black tabular-nums">
            {loading ? '—' : `${metrics.completionRatePct}%`}
          </p>
        </div>
      </div>

      {/* Queue Task List */}
      <div className="rounded-2xl border border-zinc-200 bg-white divide-y divide-zinc-100">
        {taskItems.map((item) => (
          <div
            key={item.label}
            className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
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
              onClick={() => onNavigateSection('training')}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-[#FAFAFA] hover:border-black hover:bg-white text-xs font-medium text-black whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
            >
              Inspect in Training
            </button>
          </div>
        ))}
      </div>

      {/* Presence Matrix */}
      <div className="p-6 rounded-2xl border border-zinc-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-bold text-black">Daily Submission Matrix ({windowDays}d)</h2>
          <div className="inline-flex items-center p-0.5 rounded-lg border border-zinc-200 bg-[#F7F7F7]">
            {([7, 30] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setWindowDays(days)}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  windowDays === days ? 'bg-[#09090B] text-white' : 'text-zinc-600 hover:text-black'
                }`}
              >
                {days} Days
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-7 sm:grid-cols-10 gap-1.5">
          {attendance.buckets.map((bucket) => {
            const tone =
              bucket.count === 0
                ? 'bg-zinc-50 border-zinc-200 text-zinc-400'
                : bucket.count >= 5
                ? 'bg-[#09090B] border-black text-white'
                : 'bg-zinc-300 border-zinc-400 text-black';
            return (
              <div
                key={bucket.dateKey}
                title={`${bucket.dateKey}: ${bucket.count} submission(s)`}
                className={`h-9 rounded-md border flex items-center justify-center text-[10px] font-medium tabular-nums ${tone}`}
              >
                {bucket.dateKey.slice(8)}
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent Submissions */}
      <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-200 bg-[#FAFAFA] flex items-center justify-between">
          <h2 className="text-sm font-bold text-black">Recent Activity</h2>
          <span className="text-xs text-zinc-500">Latest canonical uploads</span>
        </div>
        {recentRows.length === 0 ? (
          <div className="p-6 text-xs text-zinc-500">
            No corpus archives uploaded yet. Visit Training to submit your first archive.
          </div>
        ) : (
          <div className="divide-y divide-zinc-100">
            {recentRows.map((row) => (
              <div
                key={row.id}
                className="px-6 py-3 flex items-center justify-between gap-4 hover:bg-zinc-50/70 transition-colors"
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

export const NotificationsSection: React.FC<WorkspaceSectionSharedProps> = ({
  rows,
  isAdmin,
  adminFilterMineOnly,
  onNavigateSection,
}) => {
  const [filter, setFilter] = useState<'all' | 'pipeline' | 'system'>('all');
  const [readIds, setReadIds] = useState<Record<string, boolean>>({});

  const items = useMemo(() => {
    const pipelineItems = rows.slice(0, 8).map((row) => ({
      id: `upload-${row.id}`,
      category: 'pipeline' as const,
      title: `Archive ${formatRowDisplayFilename(row, isAdmin, adminFilterMineOnly)} · ${
        row.status || 'queued'
      }`,
      detail: `Training: ${row.training_status || 'none'} · Quality: ${
        row.quality_status || 'unchecked'
      } (${formatBytesCompact(row.file_size_bytes)})`,
      time: new Date(row.created_at).toLocaleString(),
    }));

    const systemItems = [
      {
        id: 'sys-corpus-host',
        category: 'system' as const,
        title: 'Corpus Generator workspace ready inside Training',
        detail: 'All uploads preserve contiguous disk serial 1..N and per-contributor 1..K views.',
        time: 'Active',
      },
      {
        id: 'sys-canonical-sync',
        category: 'system' as const,
        title: 'Automatic canonical serial storage naming active',
        detail: 'New ZIP uploads normalize automatically on publish with background compaction.',
        time: 'Active',
      },
    ];

    const combined = [...systemItems, ...pipelineItems];
    if (filter === 'all') return combined;
    return combined.filter((item) => item.category === filter);
  }, [rows, isAdmin, adminFilterMineOnly, filter]);

  const unreadCount = items.filter((item) => !readIds[item.id]).length;

  const markAllRead = () => {
    const next: Record<string, boolean> = { ...readIds };
    for (const item of items) next[item.id] = true;
    setReadIds(next);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-black shrink-0" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
              Notifications
            </span>
          </div>
          <h1 className="mt-1 text-2xl sm:text-[28px] font-bold tracking-tight text-black">
            Activity & Alerts
          </h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Pipeline status transitions and workspace announcements ({unreadCount} unread).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-lg border border-zinc-200 bg-[#F7F7F7]">
            {(['all', 'pipeline', 'system'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold capitalize transition-colors cursor-pointer ${
                  filter === tab ? 'bg-[#09090B] text-white' : 'text-zinc-600 hover:text-black'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={markAllRead}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 bg-white hover:border-black text-xs font-medium text-black cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Mark all read</span>
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-zinc-200 bg-white divide-y divide-zinc-100">
        {items.map((item) => {
          const isRead = Boolean(readIds[item.id]);
          return (
            <div
              key={item.id}
              onClick={() => setReadIds((prev) => ({ ...prev, [item.id]: true }))}
              className="px-6 py-4 flex items-start justify-between gap-4 hover:bg-zinc-50/70 transition-colors cursor-pointer"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span
                  className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                    isRead ? 'bg-zinc-200' : 'bg-[#09090B]'
                  }`}
                />
                <div className="min-w-0">
                  <p
                    className={`text-sm ${
                      isRead ? 'font-medium text-zinc-700' : 'font-semibold text-black'
                    }`}
                  >
                    {item.title}
                  </p>
                  <p className="text-xs text-zinc-500 mt-0.5">{item.detail}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-[11px] text-zinc-400 tabular-nums hidden sm:inline">
                  {item.time}
                </span>
                {item.category === 'pipeline' && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNavigateSection('training');
                    }}
                    className="px-2.5 py-1 rounded-md border border-zinc-200 bg-white hover:border-black text-[11px] font-medium text-black cursor-pointer"
                  >
                    Open
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface ChatThreadMessage {
  id: string;
  sender: string;
  role: string;
  body: string;
  time: string;
}

const INITIAL_CHAT_CHANNELS: Record<string, ChatThreadMessage[]> = {
  '#general': [
    {
      id: 'm1',
      sender: 'Craftly Ops',
      role: 'System',
      body: 'Workspace hierarchy channels are active. Use #corpus-ops for training dataset reviews.',
      time: '09:00',
    },
    {
      id: 'm2',
      sender: 'Quality Desk',
      role: 'Operations',
      body: 'Canonical archive sequencing 1..N verified across recent uploads.',
      time: '11:20',
    },
  ],
  '#corpus-ops': [
    {
      id: 'm3',
      sender: 'Training Coordinator',
      role: 'Admin',
      body: 'Remember to validate ZIP manifests against Prompt V22 before marking batches completed.',
      time: '14:15',
    },
  ],
  '#quality-review': [
    {
      id: 'm4',
      sender: 'QA Lead',
      role: 'Reviewer',
      body: 'Flagged items appear inside Training → Corpus Generator under the Needs Fix tab.',
      time: '16:40',
    },
  ],
};

export const ChatSection: React.FC<WorkspaceSectionSharedProps> = ({ displayName, roleTitle }) => {
  const channelNames = Object.keys(INITIAL_CHAT_CHANNELS);
  const [activeChannel, setActiveChannel] = useState<string>(channelNames[0]);
  const [messagesByChannel, setMessagesByChannel] =
    useState<Record<string, ChatThreadMessage[]>>(INITIAL_CHAT_CHANNELS);
  const [draft, setDraft] = useState('');

  const messages = messagesByChannel[activeChannel] ?? [];

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setMessagesByChannel((prev) => ({
      ...prev,
      [activeChannel]: [
        ...(prev[activeChannel] ?? []),
        {
          id: `local-${Date.now()}`,
          sender: displayName,
          role: roleTitle,
          body: text,
          time: nowLabel,
        },
      ],
    }));
    setDraft('');
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-zinc-200 pb-5">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-black shrink-0" />
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
            Chat
          </span>
        </div>
        <h1 className="mt-1 text-2xl sm:text-[28px] font-bold tracking-tight text-black">
          Workspace Chat
        </h1>
        <p className="mt-1 text-[13px] text-zinc-500">
          Direct operational channels for workspace contributors and reviewers.
        </p>
      </div>

      <div className="rounded-2xl border border-zinc-200 bg-white grid grid-cols-1 md:grid-cols-[210px_1fr] overflow-hidden min-h-[380px]">
        <div className="border-b md:border-b-0 md:border-r border-zinc-200 bg-[#F7F7F7] p-3 space-y-1">
          <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            Channels
          </p>
          {channelNames.map((channel) => {
            const isSelected = activeChannel === channel;
            return (
              <button
                key={channel}
                type="button"
                onClick={() => setActiveChannel(channel)}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#09090B] text-white'
                    : 'text-zinc-700 hover:text-black hover:bg-zinc-200/60'
                }`}
              >
                {channel}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col min-w-0">
          <div className="px-5 py-3.5 border-b border-zinc-200 flex items-center justify-between">
            <span className="text-sm font-bold text-black">{activeChannel}</span>
            <span className="text-[11px] text-zinc-400">Workspace session thread</span>
          </div>

          <div className="flex-1 p-5 space-y-4 overflow-y-auto">
            {messages.map((msg) => (
              <div key={msg.id} className="space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-black">{msg.sender}</span>
                  <span className="px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600 text-[10px]">
                    {msg.role}
                  </span>
                  <span className="text-zinc-400 text-[11px] tabular-nums">{msg.time}</span>
                </div>
                <p className="text-sm text-zinc-700 leading-relaxed">{msg.body}</p>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleSend}
            className="p-3.5 border-t border-zinc-200 bg-[#FAFAFA] flex items-center gap-2"
          >
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Message ${activeChannel}...`}
              className="flex-1 min-w-0 px-3.5 py-2 rounded-lg border border-zinc-200 bg-white text-xs text-black placeholder:text-zinc-400 focus:outline-none focus:border-black"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export const DepartmentSection: React.FC<WorkspaceSectionSharedProps> = ({
  rows,
  isAdmin,
  displayName,
  userId,
  userEmail,
  profile,
  onNavigateSection,
}) => {
  const access = useMemo(
    () =>
      resolveDepartmentAccess({
        profile,
        isAdmin,
        displayName,
      }),
    [profile, isAdmin, displayName]
  );

  const [selectedDepartmentId, setSelectedDepartmentId] = useState<DepartmentId>(
    access.assignedDepartment
  );
  const effectiveDepartmentId: DepartmentId = access.canAccessDepartment(selectedDepartmentId)
    ? selectedDepartmentId
    : access.assignedDepartment;

  useEffect(() => {
    setSelectedDepartmentId(access.assignedDepartment);
  }, [access.assignedDepartment]);

  const [selectedResource, setSelectedResource] = useState<DepartmentResourceType>('members');
  const allowedResourceSet = useMemo(
    () => new Set(access.allowedResourceTabs.map((t) => t.id)),
    [access.allowedResourceTabs]
  );
  const effectiveResource: DepartmentResourceType = allowedResourceSet.has(selectedResource)
    ? selectedResource
    : 'members';

  const [memberSearchOpen, setMemberSearchOpen] = useState(false);
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  const [liveMembers, setLiveMembers] = useState<LiveDepartmentMemberRow[]>([]);
  const [liveResources, setLiveResources] = useState<DepartmentResourceItem[]>([]);
  const [livePlaybook, setLivePlaybook] = useState<LiveDepartmentPlaybookRow | null>(null);
  const [playbookDownloading, setPlaybookDownloading] = useState(false);
  const [playbookUploading, setPlaybookUploading] = useState(false);
  const [playbookStatusNote, setPlaybookStatusNote] = useState<string | null>(null);
  const playbookInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPlaybookStatusNote(null);
    if (!isSupabaseConfigured || !userId) return;
    let cancelled = false;

    const loadDepartmentData = async () => {
      try {
        const rpcRes = await supabase.rpc('get_department_members', {
          target_department: effectiveDepartmentId,
        });
        if (!cancelled && !rpcRes.error && Array.isArray(rpcRes.data)) {
          setLiveMembers(rpcRes.data as LiveDepartmentMemberRow[]);
        } else if (!cancelled && rpcRes.error) {
          setLiveMembers([]);
        }
      } catch {
        if (!cancelled) setLiveMembers([]);
      }

      try {
        const resQuery = await supabase
          .from('department_resources')
          .select('id, resource_type, title, summary, status, owner_name, updated_at')
          .eq('department_id', effectiveDepartmentId)
          .order('created_at', { ascending: false })
          .limit(50);

        if (!cancelled && !resQuery.error && Array.isArray(resQuery.data)) {
          const mapped = (
            resQuery.data as Array<{
              id: string;
              resource_type: Exclude<DepartmentResourceType, 'analytics' | 'members'>;
              title: string;
              summary: string;
              status: string;
              owner_name?: string | null;
              updated_at?: string | null;
            }>
          ).map((r) => ({
            id: r.id,
            resourceType: r.resource_type,
            title: r.title,
            summary: r.summary,
            status: r.status,
            ownerName: r.owner_name || 'Department Lead',
            updatedLabel: r.updated_at ? new Date(r.updated_at).toLocaleDateString() : 'Active',
          }));
          setLiveResources(mapped);
        } else if (!cancelled && resQuery.error) {
          setLiveResources([]);
        }
      } catch {
        if (!cancelled) setLiveResources([]);
      }

      try {
        const playbookRes = await supabase
          .from('department_playbooks')
          .select('department_id, title, subtitle, filename, storage_path, file_size_bytes, updated_at')
          .eq('department_id', effectiveDepartmentId)
          .maybeSingle();

        if (!cancelled && !playbookRes.error && playbookRes.data) {
          setLivePlaybook(playbookRes.data as LiveDepartmentPlaybookRow);
        } else if (!cancelled) {
          setLivePlaybook(null);
        }
      } catch {
        if (!cancelled) setLivePlaybook(null);
      }
    };

    void loadDepartmentData();
    return () => {
      cancelled = true;
    };
  }, [effectiveDepartmentId, userId]);

  const activeDeptDef = useMemo(
    () => getDepartmentDefinition(effectiveDepartmentId),
    [effectiveDepartmentId]
  );

  const members = useMemo(
    () =>
      buildDepartmentMembersForView({
        departmentId: effectiveDepartmentId,
        access,
        currentUserId: userId,
        currentUserName: displayName,
        currentUserEmail: userEmail,
        liveMembers,
        uploadRows: rows,
      }),
    [effectiveDepartmentId, access, userId, displayName, userEmail, liveMembers, rows]
  );

  const filteredMembers = useMemo(() => {
    const q = memberSearchQuery.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.name.toLowerCase().includes(q) || m.positionTitle.toLowerCase().includes(q)
    );
  }, [members, memberSearchQuery]);

  const selectedMember = useMemo(() => {
    const found = filteredMembers.find((m) => m.id === selectedMemberId);
    return found ?? filteredMembers[0] ?? members[0] ?? null;
  }, [filteredMembers, selectedMemberId, members]);

  useEffect(() => {
    if (selectedMember && selectedMember.id !== selectedMemberId) {
      setSelectedMemberId(selectedMember.id);
    }
  }, [selectedMember, selectedMemberId]);

  const resourceItems = useMemo(
    () =>
      buildDepartmentResourcesForView({
        departmentId: effectiveDepartmentId,
        access,
        liveResources,
        uploadRows: rows,
      }),
    [effectiveDepartmentId, access, liveResources, rows]
  );

  const activeResourceItems = useMemo(
    () => resourceItems.filter((item) => item.resourceType === effectiveResource),
    [resourceItems, effectiveResource]
  );

  const activeResourceLabel =
    access.allowedResourceTabs.find((tab) => tab.id === effectiveResource)?.label ?? 'Resources';

  const playbookView = useMemo(
    () =>
      buildDepartmentPlaybookView({
        departmentId: effectiveDepartmentId,
        livePlaybook,
      }),
    [effectiveDepartmentId, livePlaybook]
  );

  const analyticsSummary = useMemo(
    () =>
      buildDepartmentAnalytics({
        departmentId: effectiveDepartmentId,
        members,
        resources: resourceItems,
      }),
    [effectiveDepartmentId, members, resourceItems]
  );

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  const handleDownloadPlaybookPdf = async () => {
    if (playbookDownloading) return;
    setPlaybookDownloading(true);
    setPlaybookStatusNote(null);

    try {
      if (playbookView.storagePath && isSupabaseConfigured) {
        const { data: downloadedBlob, error: dlErr } = await supabase.storage
          .from('department-playbooks')
          .download(playbookView.storagePath);
        if (!dlErr && downloadedBlob) {
          triggerBlobDownload(downloadedBlob, playbookView.filename);
          return;
        }
      }

      const fallbackBytes = buildDepartmentHandbookPdfBytes(effectiveDepartmentId);
      const fallbackCopy = new Uint8Array(fallbackBytes.length);
      fallbackCopy.set(fallbackBytes);
      triggerBlobDownload(
        new Blob([fallbackCopy.buffer], { type: 'application/pdf' }),
        playbookView.filename
      );
    } catch {
      setPlaybookStatusNote('Unable to download handbook PDF right now.');
    } finally {
      setPlaybookDownloading(false);
    }
  };

  const handleUploadPlaybookPdf = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !access.canManageResources || !userId) return;

    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setPlaybookStatusNote('Please select a valid .PDF document.');
      return;
    }

    setPlaybookUploading(true);
    setPlaybookStatusNote(null);
    const storagePath = buildDepartmentPlaybookStoragePath(effectiveDepartmentId, file.name);

    try {
      const { error: uploadErr } = await supabase.storage
        .from('department-playbooks')
        .upload(storagePath, file, {
          contentType: 'application/pdf',
          upsert: true,
        });

      if (uploadErr) {
        throw new Error(uploadErr.message);
      }

      const nextRow: LiveDepartmentPlaybookRow = {
        department_id: effectiveDepartmentId,
        title: `${activeDeptDef.label} Executive Handbook`,
        subtitle: `Workspace product manual for ${activeDeptDef.label} executives.`,
        filename: file.name,
        storage_path: storagePath,
        file_size_bytes: file.size,
        updated_at: new Date().toISOString(),
      };

      const { error: upsertErr } = await supabase
        .from('department_playbooks')
        .upsert(
          {
            ...nextRow,
            updated_by: userId,
          },
          { onConflict: 'department_id' }
        );

      if (upsertErr) {
        throw new Error(upsertErr.message);
      }

      setLivePlaybook(nextRow);
      setPlaybookStatusNote(`Updated ${activeDeptDef.label} handbook PDF.`);
    } catch (err) {
      setPlaybookStatusNote(
        err instanceof Error ? err.message : 'Unable to upload department playbook PDF.'
      );
    } finally {
      setPlaybookUploading(false);
    }
  };

  return (
    <div>
      {/* Department Page Header matching reference screenshot */}
      <div className="pb-5 border-b border-zinc-200 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-black leading-tight">
            Department
          </h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Department resources, review queues, and operating decisions.
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-zinc-200 bg-[#FAFAFA] text-[11px] font-medium text-zinc-700 self-start sm:self-auto shrink-0">
          {!access.canAccessAllDepartments && <Lock className="w-3 h-3 text-zinc-500 shrink-0" />}
          <span>
            {access.canAccessAllDepartments
              ? 'CEO · All 5 Departments'
              : `${activeDeptDef.label} · ${access.positionTitle}`}
          </span>
        </span>
      </div>

      {/* Reference Two-Column Monochrome Split */}
      <div className="flex flex-col lg:flex-row min-w-0">
        {/* Left Sub-Sidebar: DEPARTMENTS, <DEPT> RESOURCES, MEMBERS */}
        <div className="w-full lg:w-[248px] shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-200 py-5 lg:pr-5 space-y-6">
          {/* DEPARTMENTS */}
          <div>
            <p className="px-1 mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              DEPARTMENTS
            </p>
            <div className="space-y-1">
              {access.visibleDepartments.map((dept) => {
                const isSelected = effectiveDepartmentId === dept.id;
                return (
                  <button
                    key={dept.id}
                    type="button"
                    onClick={() => {
                      if (access.canAccessDepartment(dept.id)) {
                        setSelectedDepartmentId(dept.id);
                      }
                    }}
                    className={`w-full text-left px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#09090B] text-white'
                        : 'text-zinc-700 hover:text-black hover:bg-zinc-100'
                    }`}
                  >
                    {dept.label}
                  </button>
                );
              })}
            </div>
            {!access.canAccessAllDepartments && (
              <p className="px-1 mt-2 text-[11px] text-zinc-400 leading-snug">
                Scoped to assigned department ({activeDeptDef.label}).
              </p>
            )}
          </div>

          {/* <DEPARTMENT> RESOURCES */}
          <div className="pt-5 border-t border-zinc-100">
            <p className="px-1 mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              {activeDeptDef.resourcesHeading}
            </p>
            <div className="space-y-1">
              {access.allowedResourceTabs.map((tab) => {
                const isSelected = effectiveResource === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSelectedResource(tab.id)}
                    className={`w-full text-left px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#09090B] text-white'
                        : 'text-zinc-700 hover:text-black hover:bg-zinc-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* MEMBERS Directory inside Left Sub-Sidebar when Members is active */}
          {effectiveResource === 'members' && (
            <div className="pt-5 border-t border-zinc-100">
              <div className="flex items-center justify-between px-1 mb-2">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                  MEMBERS
                </p>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-zinc-500 tabular-nums">
                    {filteredMembers.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMemberSearchOpen((prev) => !prev)}
                    title="Search department members"
                    aria-label="Search department members"
                    className="text-zinc-500 hover:text-black transition-colors cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {memberSearchOpen && (
                <div className="mb-2">
                  <input
                    type="text"
                    value={memberSearchQuery}
                    onChange={(e) => setMemberSearchQuery(e.target.value)}
                    placeholder="Filter members..."
                    className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs text-black placeholder:text-zinc-400 focus:outline-none focus:border-black"
                  />
                </div>
              )}

              <div className="max-h-[220px] overflow-y-auto space-y-0.5 pr-1">
                {filteredMembers.length === 0 ? (
                  <p className="px-2 py-2 text-xs text-zinc-400">No matching members.</p>
                ) : (
                  filteredMembers.map((member) => {
                    const isActive =
                      effectiveResource === 'members' && selectedMember?.id === member.id;
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => {
                          setSelectedResource('members');
                          setSelectedMemberId(member.id);
                        }}
                        className={`w-full text-left px-3.5 py-2 rounded-lg text-xs font-medium transition-colors truncate cursor-pointer ${
                          isActive
                            ? 'bg-[#09090B] text-white'
                            : 'text-zinc-700 hover:text-black hover:bg-zinc-100'
                        }`}
                      >
                        {member.name}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Detail Pane */}
        <div className="flex-1 min-w-0 py-6 lg:pl-8">
          {effectiveResource === 'analytics' ? (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-black">
                  {analyticsSummary.departmentLabel}
                </h2>
                <p className="mt-1 text-xs text-zinc-500">
                  Department performance cadence, member readiness, and operational throughput.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="p-4 rounded-xl border border-zinc-200 bg-white">
                  <p className="text-[11px] font-medium text-zinc-500">Avg Performance</p>
                  <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
                    {analyticsSummary.avgPerformanceScore}
                  </p>
                  <p className="mt-2 text-[11px] text-zinc-400">Across {analyticsSummary.memberCount} member(s)</p>
                </div>

                <div className="p-4 rounded-xl border border-zinc-200 bg-white">
                  <p className="text-[11px] font-medium text-zinc-500">Avg Attendance</p>
                  <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
                    {analyticsSummary.avgAttendancePct.toFixed(1)}%
                  </p>
                  <p className="mt-2 text-[11px] text-zinc-400">14-day window presence</p>
                </div>

                <div className="p-4 rounded-xl border border-zinc-200 bg-white">
                  <p className="text-[11px] font-medium text-zinc-500">Verified Work Days</p>
                  <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
                    {analyticsSummary.totalAcceptedWorkDays}
                  </p>
                  <p className="mt-2 text-[11px] text-zinc-400">Accepted evidence count</p>
                </div>

                <div className="p-4 rounded-xl border border-zinc-200 bg-white">
                  <p className="text-[11px] font-medium text-zinc-500">Open Blockers</p>
                  <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
                    {analyticsSummary.openBlockersCount}
                  </p>
                  <p className="mt-2 text-[11px] text-zinc-400">
                    {analyticsSummary.activeProjectsCount} active project(s)
                  </p>
                </div>
              </div>

              <div className="p-5 rounded-xl border border-zinc-200 bg-white space-y-3">
                <p className="text-xs font-bold text-black">Department Readiness Summary</p>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-zinc-600">
                    <span>Attendance Consistency</span>
                    <span className="tabular-nums font-medium text-black">
                      {analyticsSummary.avgAttendancePct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-zinc-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#09090B]"
                      style={{ width: `${Math.min(100, Math.max(4, analyticsSummary.avgAttendancePct))}%` }}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-zinc-600">
                    <span>Performance Index</span>
                    <span className="tabular-nums font-medium text-black">
                      {analyticsSummary.avgPerformanceScore}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-zinc-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-zinc-600"
                      style={{ width: `${Math.min(100, Math.max(4, analyticsSummary.avgPerformanceScore))}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          ) : effectiveResource === 'playbook' ? (
            <div>
              {/* Playbook Header matching reference screenshot */}
              <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-black leading-tight">
                {playbookView.departmentLabel}
              </h2>
              <p className="mt-1 text-xs text-zinc-500">{playbookView.pageSubtitle}</p>

              {/* Executive Handbook Card matching reference screenshot 1:1 */}
              <div className="mt-5 rounded-xl border border-zinc-200 bg-white p-6">
                <h3 className="text-base sm:text-[17px] font-bold tracking-tight text-black">
                  {playbookView.handbookTitle}
                </h3>
                <p className="mt-1 text-xs text-zinc-500">{playbookView.handbookSubtitle}</p>

                <div className="mt-6 flex items-center justify-between gap-4 text-[11px] text-zinc-500">
                  <span className="font-medium text-zinc-600 truncate">
                    {playbookView.filename}
                  </span>
                  <span className="tabular-nums shrink-0">{playbookView.fileSizeLabel}</span>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={handleDownloadPlaybookPdf}
                    disabled={playbookDownloading}
                    className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {playbookDownloading ? 'Preparing PDF...' : 'Download PDF'}
                  </button>

                  {access.canManageResources && (
                    <div className="flex items-center gap-2">
                      <input
                        ref={playbookInputRef}
                        type="file"
                        accept="application/pdf,.pdf"
                        onChange={handleUploadPlaybookPdf}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => playbookInputRef.current?.click()}
                        disabled={playbookUploading}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 bg-white hover:border-black text-xs font-medium text-black transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {playbookUploading
                            ? 'Uploading...'
                            : playbookView.isCustomUploaded
                            ? 'Replace PDF'
                            : 'Upload PDF'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                {playbookStatusNote && (
                  <p className="mt-3 text-xs text-zinc-600">{playbookStatusNote}</p>
                )}
              </div>
            </div>
          ) : effectiveResource === 'members' && selectedMember ? (
            <div>
              {/* Member Identity + Rank */}
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-black truncate">
                    {selectedMember.name}
                  </h2>
                  <p className="mt-1 text-xs text-zinc-500">
                    {selectedMember.positionTitle} · {selectedMember.departmentLabel}
                  </p>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-xl sm:text-[22px] font-bold tracking-tight text-black tabular-nums leading-none">
                    #{selectedMember.rank}
                  </p>
                  <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                    DEPARTMENT RANK
                  </p>
                </div>
              </div>

              {/* Four Summary Metric Cards matching reference layout */}
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="p-4 rounded-xl border border-zinc-200 bg-white">
                  <p className="text-[11px] font-medium text-zinc-500">Performance</p>
                  <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
                    {selectedMember.performanceScore}
                  </p>
                  <p className="mt-2 text-[11px] text-zinc-400">Current 14-day evidence</p>
                </div>

                <div className="p-4 rounded-xl border border-zinc-200 bg-white">
                  <p className="text-[11px] font-medium text-zinc-500">Application</p>
                  <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
                    {selectedMember.applicationScore}
                  </p>
                  <p className="mt-2 text-[11px] text-zinc-400">Initial application quality</p>
                </div>

                <div className="p-4 rounded-xl border border-zinc-200 bg-white">
                  <p className="text-[11px] font-medium text-zinc-500">Attendance</p>
                  <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
                    {selectedMember.attendancePct.toFixed(1)}%
                  </p>
                  <p className="mt-2 text-[11px] text-zinc-400">
                    {selectedMember.presentDays} present days
                  </p>
                </div>

                <div className="p-4 rounded-xl border border-zinc-200 bg-white">
                  <p className="text-[11px] font-medium text-zinc-500">Accepted work</p>
                  <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
                    {selectedMember.acceptedWorkDays}
                  </p>
                  <p className="mt-2 text-[11px] text-zinc-400">Days with accepted evidence</p>
                </div>
              </div>

              {/* Manager / Last Active / Contact Block */}
              <div className="mt-6 pt-5 border-t border-zinc-100 grid grid-cols-1 sm:grid-cols-2 gap-y-4 gap-x-8">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                    MANAGER
                  </p>
                  <p className="mt-1 text-xs font-medium text-zinc-800">
                    {selectedMember.managerName}
                  </p>
                </div>

                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                    LAST ACTIVE
                  </p>
                  <p className="mt-1 text-xs font-medium text-zinc-800 tabular-nums">
                    {selectedMember.lastActiveLabel}
                  </p>
                </div>

                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                    CONTACT
                  </p>
                  <p className="mt-1 text-xs font-medium text-black underline underline-offset-4">
                    {selectedMember.contactLabel}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold tracking-tight text-black">
                    {activeDeptDef.label} · {activeResourceLabel}
                  </h2>
                  <p className="text-xs text-zinc-500 mt-0.5">{activeDeptDef.description}</p>
                </div>

                {effectiveDepartmentId === 'operations' && effectiveResource === 'projects' && (
                  <button
                    type="button"
                    onClick={() => onNavigateSection('training')}
                    className="px-3.5 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap"
                  >
                    Open Corpus Generator
                  </button>
                )}
              </div>

              <div className="rounded-2xl border border-zinc-200 bg-white divide-y divide-zinc-100">
                {activeResourceItems.length === 0 ? (
                  <div className="p-6 text-xs text-zinc-500">
                    No {activeResourceLabel.toLowerCase()} records available in your current scope.
                  </div>
                ) : (
                  activeResourceItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-black">{item.title}</p>
                        <p className="text-xs text-zinc-500 mt-1 leading-relaxed">{item.summary}</p>
                        <p className="text-[11px] text-zinc-400 mt-2">
                          Owner: {item.ownerName} · Updated: {item.updatedLabel}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-md border border-zinc-200 bg-[#FAFAFA] text-[11px] font-semibold text-black self-start sm:self-auto shrink-0">
                        {item.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const SupportSection: React.FC<{ onNavigateSection: (s: WorkspaceSection) => void }> = ({
  onNavigateSection,
}) => {
  const guides = [
    {
      title: 'Corpus Archive Packaging (.zip)',
      detail:
        'Upload valid .zip archives via Training → Corpus Generator. Multiple ZIPs can be selected at once without filename restrictions.',
    },
    {
      title: 'Canonical Disk Serial (1..N) & Contributor Index (1..K)',
      detail:
        'Uploads normalize automatically onto canonical disk serial names and compact gaplessly whenever rows are removed.',
    },
    {
      title: 'Prompt V22 Reference Specification',
      detail:
        'Download the official Craftly-Alphabet-R11.4-Corpus-Generator-Prompt-V22.md specification for dataset generation rules.',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <Headphones className="w-4 h-4 text-black shrink-0" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
              Support
            </span>
          </div>
          <h1 className="mt-1 text-2xl sm:text-[28px] font-bold tracking-tight text-black">
            Documentation & Support
          </h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Operational guides, specification downloads, and corpus workflow instructions.
          </p>
        </div>

        <a
          href="/Craftly-Alphabet-R11.4-Corpus-Generator-Prompt-V22.md"
          download="Craftly-Alphabet-R11.4-Corpus-Generator-Prompt-V22.md"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors self-start sm:self-auto whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Download Prompt V22 (.md)</span>
        </a>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {guides.map((guide) => (
          <div key={guide.title} className="p-5 rounded-2xl border border-zinc-200 bg-white space-y-2">
            <h2 className="text-sm font-bold text-black">{guide.title}</h2>
            <p className="text-xs text-zinc-600 leading-relaxed">{guide.detail}</p>
          </div>
        ))}
      </div>

      <div className="p-5 rounded-2xl border border-zinc-200 bg-[#FAFAFA] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-black">Need to submit a corpus archive right now?</p>
          <p className="text-xs text-zinc-500 mt-0.5">
            Open Training to launch the Corpus Generator uploader and queue inspector.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigateSection('training')}
          className="px-4 py-2 rounded-lg border border-zinc-300 bg-white hover:border-black text-xs font-semibold text-black cursor-pointer self-start sm:self-auto whitespace-nowrap"
        >
          Go to Training
        </button>
      </div>
    </div>
  );
};

export const AgentSection: React.FC<{
  isAdmin: boolean;
  onNavigateSection: (s: WorkspaceSection) => void;
}> = ({ isAdmin, onNavigateSection }) => {
  const capabilities = [
    {
      title: 'Canonical Storage Renamer',
      status: 'Active',
      detail: 'Normalizes uploaded archives onto gapless 1..N disk serial filenames automatically.',
    },
    {
      title: '1M-Scale SWR Snapshot Sync',
      status: 'Active',
      detail: 'Maintains instant cached dashboard state with delta keyset synchronization.',
    },
    {
      title: 'CLI API Key Provisioning',
      status: isAdmin ? 'Admin Ready' : 'Admin Only',
      detail:
        'Scoped SHA-256 CLI tokens for automated training downloaders live inside Training → Corpus Generator.',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <Bot className="w-4 h-4 text-black shrink-0" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
              Agent
            </span>
          </div>
          <h1 className="mt-1 text-2xl sm:text-[28px] font-bold tracking-tight text-black">
            Agent & Automation
          </h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Background reconciliation workers, CLI automation access, and pipeline guards.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateSection('training')}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap"
        >
          <Terminal className="w-3.5 h-3.5" />
          <span>{isAdmin ? 'Manage CLI Keys in Training' : 'Open Training'}</span>
        </button>
      </div>

      <div className="rounded-2xl border border-zinc-200 bg-white divide-y divide-zinc-100">
        {capabilities.map((cap) => (
          <div key={cap.title} className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-black">{cap.title}</p>
              <p className="text-xs text-zinc-500 mt-0.5">{cap.detail}</p>
            </div>
            <span className="px-2.5 py-1 rounded-md border border-zinc-200 bg-[#FAFAFA] text-[11px] font-semibold text-black self-start sm:self-auto shrink-0">
              {cap.status}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const FeedbackSection: React.FC<WorkspaceSectionSharedProps> = ({
  isAdmin,
  displayName,
  roleTitle,
  userId,
  profile,
}) => {
  const access = useMemo(
    () =>
      resolveDepartmentAccess({
        profile,
        isAdmin,
        displayName,
      }),
    [profile, isAdmin, displayName]
  );
  const canTriage = isAdmin || access.isCeo;

  const [items, setItems] = useState<WorkspaceFeedbackItem[]>(() => readFeedbackCache());
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [activeKind, setActiveKind] = useState<FeedbackKind>('bug_report');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftPriority, setDraftPriority] = useState<FeedbackPriority>('medium');
  const [submitting, setSubmitting] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [adminNoteDraft, setAdminNoteDraft] = useState('');
  const [tableUnavailable, setTableUnavailable] = useState(false);

  const isMissingTableError = (err: unknown): boolean => {
    if (!err || typeof err !== 'object') return false;
    const code = String((err as { code?: unknown }).code || '').trim();
    const msg = String((err as { message?: unknown }).message || '').toLowerCase();
    return (
      code === '42P01' ||
      code === 'PGRST205' ||
      (msg.includes('workspace_feedback') && msg.includes('does not exist'))
    );
  };

  useEffect(() => {
    if (!isSupabaseConfigured || !userId) {
      setLoading(false);
      return;
    }
    let cancelled = false;

    const loadFeedback = async () => {
      try {
        const { data, error } = await supabase
          .from('workspace_feedback')
          .select(
            'id, kind, title, description, priority, status, admin_note, department_id, submitted_by, submitter_name, submitter_role_title, reviewed_by, reviewed_at, created_at, updated_at'
          )
          .order('created_at', { ascending: false })
          .limit(200);

        if (cancelled) return;
        if (error) {
          if (isMissingTableError(error)) {
            setTableUnavailable(true);
          }
          return;
        }

        const fetched = sortFeedbackNewestFirst((data ?? []) as WorkspaceFeedbackItem[]);
        setItems(fetched);
        writeFeedbackCache(fetched);
        setTableUnavailable(false);
      } catch {
        // Retain cached view on transient network error
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadFeedback();

    const channel = supabase
      .channel('workspace_feedback_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'workspace_feedback' },
        (payload) => {
          const eventType = payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE';
          setItems((prev) => {
            const next = applyFeedbackRealtimeEvent(prev, {
              eventType,
              newRow: (payload.new ?? null) as WorkspaceFeedbackItem | null,
              oldRow: (payload.old ?? null) as { id?: string | null } | null,
            });
            writeFeedbackCache(next);
            return next;
          });
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  const kindMeta = useMemo(() => getFeedbackKindMeta(activeKind), [activeKind]);

  const filteredItems = useMemo(
    () => items.filter((item) => item.kind === activeKind),
    [items, activeKind]
  );

  const selectedItem = useMemo(
    () => filteredItems.find((item) => item.id === selectedId) ?? null,
    [filteredItems, selectedId]
  );

  useEffect(() => {
    setAdminNoteDraft(selectedItem?.admin_note || '');
  }, [selectedItem?.id, selectedItem?.admin_note]);

  const handleSwitchKind = (kind: FeedbackKind) => {
    setActiveKind(kind);
    setSelectedId(null);
    setIsCreating(false);
    setFeedbackError(null);
  };

  const handleOpenCreate = () => {
    setIsCreating(true);
    setSelectedId(null);
    setDraftTitle('');
    setDraftDescription('');
    setDraftPriority('medium');
    setFeedbackError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const validation = validateFeedbackDraft({
      title: draftTitle,
      description: draftDescription,
    });
    if (!validation.ok) {
      setFeedbackError(validation.error);
      return;
    }

    setSubmitting(true);
    setFeedbackError(null);

    const nowIso = new Date().toISOString();
    const departmentId = normalizeDepartmentId(profile?.department);
    const localId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `fb-${Date.now()}`;

    const optimisticRecord: WorkspaceFeedbackItem = {
      id: localId,
      kind: activeKind,
      title: validation.title,
      description: validation.description,
      priority: draftPriority,
      status: 'open',
      admin_note: null,
      department_id: departmentId,
      submitted_by: userId || 'local-user',
      submitter_name: displayName,
      submitter_role_title: roleTitle,
      reviewed_by: null,
      reviewed_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    try {
      let persisted = optimisticRecord;
      if (isSupabaseConfigured && userId && !tableUnavailable) {
        const { data: insertedRow, error } = await supabase
          .from('workspace_feedback')
          .insert({
            kind: activeKind,
            title: validation.title,
            description: validation.description,
            priority: draftPriority,
            department_id: departmentId,
            submitted_by: userId,
            submitter_name: displayName,
            submitter_role_title: roleTitle,
          })
          .select(
            'id, kind, title, description, priority, status, admin_note, department_id, submitted_by, submitter_name, submitter_role_title, reviewed_by, reviewed_at, created_at, updated_at'
          )
          .single();

        if (error) {
          if (!isMissingTableError(error)) {
            throw new Error(error.message);
          }
          setTableUnavailable(true);
        } else if (insertedRow) {
          persisted = insertedRow as WorkspaceFeedbackItem;
        }
      }

      setItems((prev) => {
        const next = applyFeedbackRealtimeEvent(prev, {
          eventType: 'INSERT',
          newRow: persisted,
        });
        writeFeedbackCache(next);
        return next;
      });
      setDraftTitle('');
      setDraftDescription('');
      setIsCreating(false);
      setSelectedId(persisted.id);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to submit feedback right now.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateStatus = async (
    targetItem: WorkspaceFeedbackItem,
    nextStatus: FeedbackStatus,
    nextNote?: string
  ) => {
    if (!canTriage || updatingStatus) return;
    setUpdatingStatus(true);
    setFeedbackError(null);

    const resolvedNote =
      typeof nextNote === 'string' ? (nextNote.trim() || null) : targetItem.admin_note;
    const nowIso = new Date().toISOString();

    try {
      let updatedRecord: WorkspaceFeedbackItem = {
        ...targetItem,
        status: nextStatus,
        admin_note: resolvedNote,
        reviewed_by: userId || targetItem.reviewed_by,
        reviewed_at: nowIso,
        updated_at: nowIso,
      };

      if (isSupabaseConfigured && userId && !tableUnavailable) {
        const { data: dbUpdated, error } = await supabase
          .from('workspace_feedback')
          .update({
            status: nextStatus,
            admin_note: resolvedNote,
            reviewed_by: userId,
            reviewed_at: nowIso,
          })
          .eq('id', targetItem.id)
          .select(
            'id, kind, title, description, priority, status, admin_note, department_id, submitted_by, submitter_name, submitter_role_title, reviewed_by, reviewed_at, created_at, updated_at'
          )
          .single();

        if (error) {
          if (!isMissingTableError(error)) {
            throw new Error(error.message);
          }
          setTableUnavailable(true);
        } else if (dbUpdated) {
          updatedRecord = dbUpdated as WorkspaceFeedbackItem;
        }
      }

      setItems((prev) => {
        const next = applyFeedbackRealtimeEvent(prev, {
          eventType: 'UPDATE',
          newRow: updatedRecord,
        });
        writeFeedbackCache(next);
        return next;
      });
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to update feedback status.'
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleDeleteItem = async (targetItem: WorkspaceFeedbackItem) => {
    const canDelete =
      canTriage || (Boolean(userId && targetItem.submitted_by === userId) && targetItem.status === 'open');
    if (!canDelete || updatingStatus) return;

    setUpdatingStatus(true);
    setFeedbackError(null);
    try {
      if (isSupabaseConfigured && userId && !tableUnavailable) {
        const { error } = await supabase
          .from('workspace_feedback')
          .delete()
          .eq('id', targetItem.id);
        if (error && !isMissingTableError(error)) {
          throw new Error(error.message);
        }
      }

      setItems((prev) => {
        const next = applyFeedbackRealtimeEvent(prev, {
          eventType: 'DELETE',
          oldRow: { id: targetItem.id },
        });
        writeFeedbackCache(next);
        return next;
      });
      setSelectedId(null);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to delete feedback item.'
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  const canDeleteSelected =
    Boolean(selectedItem) &&
    (canTriage ||
      (Boolean(userId && selectedItem?.submitted_by === userId) &&
        selectedItem?.status === 'open'));

  return (
    <div>
      {/* Feedback Page Header matching reference screenshot */}
      <div className="pb-5 border-b border-zinc-200">
        <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-black leading-tight">
          Feedback
        </h1>
        <p className="mt-1 text-[13px] text-zinc-500">Bug reports and feature requests.</p>
      </div>

      {/* Reference Two-Column Monochrome Split */}
      <div className="flex flex-col lg:flex-row min-w-0">
        {/* Left Sub-Sidebar: FEEDBACK Switcher & BUG REPORT / FEATURE REQUEST List */}
        <div className="w-full lg:w-[248px] shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-200 py-5 lg:pr-5 space-y-6">
          {/* FEEDBACK Category Switcher */}
          <div>
            <p className="px-1 mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              FEEDBACK
            </p>
            <div className="space-y-1">
              {FEEDBACK_KIND_OPTIONS.map((option) => {
                const isSelected = activeKind === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => handleSwitchKind(option.id)}
                    className={`w-full text-left px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#09090B] text-white'
                        : 'text-zinc-700 hover:text-black hover:bg-zinc-100'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Items List + Count + Create Trigger */}
          <div className="pt-5 border-t border-zinc-100">
            <div className="flex items-center justify-between px-1 mb-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                {kindMeta.listHeading}
              </p>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-zinc-500 tabular-nums">
                  {filteredItems.length}
                </span>
                <button
                  type="button"
                  onClick={handleOpenCreate}
                  title={`New ${kindMeta.label}`}
                  aria-label={`Create ${kindMeta.label}`}
                  className="text-zinc-500 hover:text-black transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="max-h-[380px] overflow-y-auto space-y-0.5 pr-1">
              {loading && filteredItems.length === 0 ? (
                <p className="px-2 py-2 text-xs text-zinc-400">Loading...</p>
              ) : filteredItems.length === 0 ? (
                <p className="px-2 py-2 text-xs text-zinc-400">
                  No {kindMeta.pluralTitle.toLowerCase()} yet. Click + to submit one.
                </p>
              ) : (
                filteredItems.map((item) => {
                  const isSelected = !isCreating && selectedItem?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setIsCreating(false);
                        setSelectedId(item.id);
                        setFeedbackError(null);
                      }}
                      title={item.title}
                      className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium truncate transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#09090B] text-white'
                          : 'text-zinc-700 hover:text-black hover:bg-zinc-100'
                      }`}
                    >
                      {item.title}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Right Detail / Create Pane */}
        <div className="flex-1 min-w-0 py-6 lg:pl-8">
          {isCreating ? (
            <div className="max-w-2xl">
              <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-black">
                {kindMeta.createHeading}
              </h2>
              <p className="mt-1 text-xs text-zinc-500">
                Submissions sync live across the workspace feedback board.
              </p>

              <form
                onSubmit={handleSubmit}
                className="mt-5 p-6 rounded-xl border border-zinc-200 bg-white space-y-4"
              >
                <div>
                  <label htmlFor="feedback-title-input" className="block text-xs font-semibold text-black mb-1.5">
                    Summary
                  </label>
                  <input
                    id="feedback-title-input"
                    type="text"
                    required
                    maxLength={160}
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder={
                      activeKind === 'bug_report'
                        ? 'Short description of the issue...'
                        : 'Short summary of the requested feature...'
                    }
                    className="w-full px-3.5 py-2 rounded-lg border border-zinc-200 bg-white text-xs text-black placeholder:text-zinc-400 focus:outline-none focus:border-black"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-black mb-1.5">Priority</label>
                  <div className="flex flex-wrap gap-1.5">
                    {FEEDBACK_PRIORITY_OPTIONS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setDraftPriority(p.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          draftPriority === p.id
                            ? 'bg-[#09090B] text-white border-black'
                            : 'bg-white text-zinc-700 border-zinc-200 hover:border-black'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label htmlFor="feedback-desc-input" className="block text-xs font-semibold text-black mb-1.5">
                    Details
                  </label>
                  <textarea
                    id="feedback-desc-input"
                    rows={5}
                    maxLength={4000}
                    value={draftDescription}
                    onChange={(e) => setDraftDescription(e.target.value)}
                    placeholder={
                      activeKind === 'bug_report'
                        ? 'Steps to reproduce, expected behavior, and observed behavior...'
                        : 'Explain the workflow need and expected benefit...'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 bg-white text-xs text-black placeholder:text-zinc-400 focus:outline-none focus:border-black"
                  />
                </div>

                {feedbackError && <p className="text-xs text-black font-medium">{feedbackError}</p>}

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{submitting ? 'Submitting...' : kindMeta.submitLabel}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsCreating(false);
                      setFeedbackError(null);
                    }}
                    className="px-4 py-2 rounded-lg border border-zinc-200 bg-white hover:border-black text-xs font-medium text-zinc-700 hover:text-black transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          ) : selectedItem ? (
            <div className="max-w-3xl space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-black leading-snug">
                    {selectedItem.title}
                  </h2>
                  <p className="mt-1.5 text-xs text-zinc-500">
                    {selectedItem.submitter_name} · {selectedItem.submitter_role_title} ·{' '}
                    {getDepartmentDefinition(selectedItem.department_id).label} ·{' '}
                    <span className="tabular-nums">
                      {new Date(selectedItem.created_at).toLocaleString()}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-2.5 py-1 rounded-md border border-zinc-200 bg-[#FAFAFA] text-[11px] font-medium text-zinc-700 capitalize">
                    {selectedItem.priority}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold ${getFeedbackStatusBadgeClass(
                      selectedItem.status
                    )}`}
                  >
                    {formatFeedbackStatusLabel(selectedItem.status)}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-200 bg-white p-5">
                <p className="text-xs sm:text-[13px] text-zinc-800 leading-relaxed whitespace-pre-wrap">
                  {selectedItem.description || 'No additional description provided.'}
                </p>
              </div>

              {selectedItem.admin_note && !canTriage && (
                <div className="rounded-xl border border-zinc-200 bg-[#FAFAFA] p-4">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                    REVIEW NOTE
                  </p>
                  <p className="mt-1 text-xs text-zinc-800 leading-relaxed">
                    {selectedItem.admin_note}
                  </p>
                </div>
              )}

              {canTriage && (
                <div className="rounded-xl border border-zinc-200 bg-[#FAFAFA] p-5 space-y-4">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400 mb-2">
                      UPDATE STATUS
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {FEEDBACK_STATUS_OPTIONS.map((opt) => {
                        const isActiveStatus = selectedItem.status === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={updatingStatus}
                            onClick={() => handleUpdateStatus(selectedItem, opt.id)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                              isActiveStatus
                                ? 'bg-[#09090B] text-white border-black'
                                : 'bg-white text-zinc-700 border-zinc-200 hover:border-black'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="feedback-admin-note"
                      className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400 mb-1.5"
                    >
                      RESOLUTION NOTE
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="feedback-admin-note"
                        type="text"
                        value={adminNoteDraft}
                        onChange={(e) => setAdminNoteDraft(e.target.value)}
                        placeholder="Add status note for submitter..."
                        className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-zinc-200 bg-white text-xs text-black placeholder:text-zinc-400 focus:outline-none focus:border-black"
                      />
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() =>
                          handleUpdateStatus(selectedItem, selectedItem.status, adminNoteDraft)
                        }
                        className="px-3.5 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        Save Note
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {feedbackError && <p className="text-xs text-black font-medium">{feedbackError}</p>}

              {canDeleteSelected && (
                <div>
                  <button
                    type="button"
                    disabled={updatingStatus}
                    onClick={() => handleDeleteItem(selectedItem)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:border-black text-xs font-medium text-zinc-600 hover:text-black transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* Empty / Unselected State matching screenshot 1:1 */
            <div className="pt-8 sm:pt-12">
              <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-black">
                {kindMeta.pluralTitle}
              </h2>
              <p className="mt-1.5 text-xs text-zinc-500">{kindMeta.emptyPrompt}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
