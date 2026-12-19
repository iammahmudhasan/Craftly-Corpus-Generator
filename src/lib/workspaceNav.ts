export type WorkspacePrimaryNavSection =
  | 'home'
  | 'work'
  | 'notifications'
  | 'chat'
  | 'department'
  | 'support'
  | 'training'
  | 'review'
  | 'agent'
  | 'developer'
  | 'signups'
  | 'feedback';

/** 'menu' is the Profile tab on phones: a hub linking to the sections not in the tab bar. */
export type WorkspaceSection = WorkspacePrimaryNavSection | 'account' | 'menu';

export type TrainingSubOption = 'corpus-generator';

export interface WorkspaceNavItem {
  id: WorkspacePrimaryNavSection;
  label: string;
  description: string;
  /** Shown and reachable only for workspace admins. */
  adminOnly?: boolean;
}

export interface TrainingSubOptionItem {
  id: TrainingSubOption;
  label: string;
  description: string;
}

export const WORKSPACE_NAV_ITEMS: readonly WorkspaceNavItem[] = [
  { id: 'home', label: 'Home', description: 'Workspace overview and performance signal' },
  { id: 'work', label: 'Work', description: 'Daily cadence, tasks, and review queue' },
  { id: 'notifications', label: 'Notifications', description: 'Recent workspace and pipeline updates' },
  { id: 'chat', label: 'Chat', description: 'Team channels and operational threads' },
  { id: 'department', label: 'Department', description: 'Team structure and contributor scope' },
  { id: 'support', label: 'Support', description: 'Documentation, Prompt V22, and troubleshooting' },
  { id: 'training', label: 'Training', description: 'Corpus Generator and dataset training tools' },
  { id: 'review', label: 'Review', description: 'Admin case review and contributor quality', adminOnly: true },
  { id: 'agent', label: 'Agent', description: 'Automated maintenance and CLI orchestration' },
  { id: 'developer', label: 'API & CLI', description: 'API keys and command-line upload access' },
  { id: 'signups', label: 'Sign-ups', description: 'Approve or reject new accounts', adminOnly: true },
  { id: 'feedback', label: 'Feedback', description: 'Submit workspace notes and improvements' },
] as const;

export const TRAINING_SUB_OPTIONS: readonly TrainingSubOptionItem[] = [
  {
    id: 'corpus-generator',
    label: 'Corpus Generator',
    description: 'Upload corpus archives, track serial 1..N sequences, and manage training queues',
  },
] as const;

/** Navigation items this user may see (admin-only items are hidden from contributors). */
export function visibleNavItems(isAdmin: boolean): readonly WorkspaceNavItem[] {
  return WORKSPACE_NAV_ITEMS.filter((item) => isAdmin || !item.adminOnly);
}

const SECTION_SET = new Set<string>(WORKSPACE_NAV_ITEMS.map((item) => item.id));

export function resolveWorkspaceSectionFromHash(hash: string | null | undefined): WorkspaceSection {
  const normalized = String(hash || '')
    .replace(/^#\/?/, '')
    .trim()
    .toLowerCase();

  if (normalized === 'corpus' || normalized === 'corpus-generator') {
    return 'training';
  }
  if (normalized === 'account' || normalized === 'profile') {
    return 'account';
  }
  if (normalized === 'api' || normalized === 'cli' || normalized === 'api-keys') {
    return 'developer';
  }
  if (normalized === 'menu') {
    return 'menu';
  }
  if (SECTION_SET.has(normalized)) {
    return normalized as WorkspaceSection;
  }
  return 'home';
}

export function getGreetingByHour(hour?: number): 'Good Morning' | 'Good Afternoon' | 'Good Evening' {
  const resolvedHour =
    typeof hour === 'number' && Number.isFinite(hour) ? hour : new Date().getHours();
  if (resolvedHour < 12) return 'Good Morning';
  if (resolvedHour < 17) return 'Good Afternoon';
  return 'Good Evening';
}

export function resolveWorkspaceRoleTitle(options: {
  isAdmin: boolean;
  isResolvingProfile: boolean;
  metadataTitle?: unknown;
  profilePositionTitle?: string | null;
  isCeo?: boolean;
  displayName?: string | null;
}): string {
  if (options.isResolvingProfile) {
    return 'Syncing profile...';
  }
  const dbTitle =
    typeof options.profilePositionTitle === 'string' && options.profilePositionTitle.trim()
      ? options.profilePositionTitle.trim()
      : '';
  if (options.isCeo) {
    return dbTitle && dbTitle.toLowerCase() !== 'contributor'
      ? dbTitle
      : 'Interim CEO';
  }
  if (dbTitle && dbTitle.toLowerCase() !== 'contributor') {
    return dbTitle;
  }
  if (typeof options.metadataTitle === 'string' && options.metadataTitle.trim()) {
    return options.metadataTitle.trim();
  }
  if (options.isAdmin) {
    const normalizedName = String(options.displayName || '').trim().toLowerCase();
    if (normalizedName.includes('mahmud')) {
      return 'Interim CEO';
    }
    return 'Administrator';
  }
  return 'Contributor';
}

export interface WorkspaceUploadSummaryRow {
  id: string;
  batch_id: string;
  uploaded_by: string;
  original_filename: string;
  storage_path: string;
  corpus_seq: number | null;
  file_size_bytes: number;
  status: string;
  training_status?: string | null;
  quality_status?: string | null;
  is_trashed?: boolean;
  created_at: string;
}

export interface DailyAttendanceBucket {
  dateKey: string;
  count: number;
  verifiedCount: number;
  totalBytes: number;
}

export function buildAttendanceSummary(
  rows: WorkspaceUploadSummaryRow[],
  options: { days?: number; nowMs?: number } = {}
): {
  daysWindow: number;
  activeDaysCount: number;
  verifiedTaskDaysCount: number;
  totalSubmissions: number;
  currentStreakDays: number;
  buckets: DailyAttendanceBucket[];
} {
  const daysWindow = Math.max(1, Math.min(options.days ?? 30, 90));
  const nowMs = options.nowMs ?? Date.now();
  const msPerDay = 86_400_000;
  const activeRows = rows.filter((r) => !r.is_trashed && r.status !== 'failed');

  const countByDate = new Map<
    string,
    { count: number; verifiedCount: number; totalBytes: number }
  >();

  for (const r of activeRows) {
    const ms = Date.parse(r.created_at);
    if (!Number.isFinite(ms)) continue;
    const dateKey = new Date(ms).toISOString().slice(0, 10);
    const prev = countByDate.get(dateKey) ?? { count: 0, verifiedCount: 0, totalBytes: 0 };
    prev.count += 1;
    prev.totalBytes += Number(r.file_size_bytes || 0);

    const st = String(r.status || '').toLowerCase();
    const ts = String(r.training_status || '').toLowerCase();
    const qs = String(r.quality_status || '').toLowerCase();
    if (st === 'completed' || ts === 'completed' || qs === 'quality_passed') {
      prev.verifiedCount += 1;
    }

    countByDate.set(dateKey, prev);
  }

  const buckets: DailyAttendanceBucket[] = [];
  let activeDaysCount = 0;
  let verifiedTaskDaysCount = 0;
  let totalSubmissions = 0;

  for (let i = daysWindow - 1; i >= 0; i -= 1) {
    const dateKey = new Date(nowMs - i * msPerDay).toISOString().slice(0, 10);
    const entry = countByDate.get(dateKey) ?? { count: 0, verifiedCount: 0, totalBytes: 0 };
    if (entry.count > 0) {
      activeDaysCount += 1;
      totalSubmissions += entry.count;
    }
    if (entry.verifiedCount > 0) {
      verifiedTaskDaysCount += 1;
    }
    buckets.push({
      dateKey,
      count: entry.count,
      verifiedCount: entry.verifiedCount,
      totalBytes: entry.totalBytes,
    });
  }

  let currentStreakDays = 0;
  for (let i = buckets.length - 1; i >= 0; i -= 1) {
    if (buckets[i].count > 0) {
      currentStreakDays += 1;
    } else if (i < buckets.length - 1) {
      break;
    }
  }

  return {
    daysWindow,
    activeDaysCount,
    verifiedTaskDaysCount,
    totalSubmissions,
    currentStreakDays,
    buckets,
  };
}

export interface PerformanceGraphPoint {
  dateKey: string;
  signal: number;
  count: number;
}

export function buildPerformanceMetrics(
  rows: WorkspaceUploadSummaryRow[],
  options: { nowMs?: number } = {}
): {
  totalActive: number;
  queuedCount: number;
  inTrainingCount: number;
  completedCount: number;
  needsFixCount: number;
  qualityCheckCount: number;
  completionRatePct: number;
  performanceSignalPct: number;
  totalBytes: number;
  avgBytes: number;
  last7DaysCount: number;
  distinctActiveDays: number;
  distinctTaskDays: number;
  series: PerformanceGraphPoint[];
} {
  const nowMs = options.nowMs ?? Date.now();
  const sevenDaysAgo = nowMs - 7 * 86_400_000;
  const active = rows.filter((r) => !r.is_trashed && r.status !== 'failed');

  let queuedCount = 0;
  let inTrainingCount = 0;
  let completedCount = 0;
  let needsFixCount = 0;
  let qualityCheckCount = 0;
  let totalBytes = 0;
  let last7DaysCount = 0;

  const activeDaySet = new Set<string>();
  const taskDaySet = new Set<string>();

  for (const r of active) {
    totalBytes += Number(r.file_size_bytes || 0);
    const ms = Date.parse(r.created_at);
    if (Number.isFinite(ms)) {
      const dateKey = new Date(ms).toISOString().slice(0, 10);
      activeDaySet.add(dateKey);
      if (ms >= sevenDaysAgo) {
        last7DaysCount += 1;
      }
      const ts = String(r.training_status || '').toLowerCase();
      const qs = String(r.quality_status || '').toLowerCase();
      const st = String(r.status || '').toLowerCase();
      if (st === 'completed' || ts === 'completed' || qs === 'quality_passed') {
        taskDaySet.add(dateKey);
      }
    }

    const ts = String(r.training_status || '').toLowerCase();
    const qs = String(r.quality_status || '').toLowerCase();
    const st = String(r.status || '').toLowerCase();

    if (st === 'completed' || ts === 'completed') completedCount += 1;
    else if (ts === 'in_training' || st === 'processing') inTrainingCount += 1;
    else queuedCount += 1;

    if (qs === 'needs_fix') needsFixCount += 1;
    else if (qs === 'in_quality_check') qualityCheckCount += 1;
  }

  const totalActive = active.length;
  const completionRatePct =
    totalActive > 0 ? Math.round((completedCount / totalActive) * 100) : 0;
  const avgBytes = totalActive > 0 ? Math.round(totalBytes / totalActive) : 0;

  const attendance14 = buildAttendanceSummary(rows, { days: 14, nowMs });
  const maxDailyCount = Math.max(
    1,
    ...attendance14.buckets.map((bucket) => bucket.count)
  );
  const series: PerformanceGraphPoint[] = attendance14.buckets.map((bucket) => {
    const activityRatio = bucket.count / maxDailyCount;
    const verifiedBonus = bucket.verifiedCount > 0 ? 15 : 0;
    const rawSignal =
      totalActive === 0
        ? 50
        : Math.min(96, Math.max(18, Math.round(35 + activityRatio * 48 + verifiedBonus)));
    return {
      dateKey: bucket.dateKey,
      signal: rawSignal,
      count: bucket.count,
    };
  });

  const activeDayRatio = Math.min(1, attendance14.activeDaysCount / 14);
  const taskRatio = totalActive > 0 ? (completedCount + inTrainingCount * 0.5) / totalActive : 0;
  const performanceSignalPct =
    totalActive === 0
      ? 0
      : Math.min(100, Math.max(12, Math.round(activeDayRatio * 45 + taskRatio * 55)));

  return {
    totalActive,
    queuedCount,
    inTrainingCount,
    completedCount,
    needsFixCount,
    qualityCheckCount,
    completionRatePct,
    performanceSignalPct,
    totalBytes,
    avgBytes,
    last7DaysCount,
    distinctActiveDays: activeDaySet.size,
    distinctTaskDays: taskDaySet.size,
    series,
  };
}
