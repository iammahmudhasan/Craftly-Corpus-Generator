export type WorkspaceSection = 'home' | 'attendance' | 'tasks' | 'performance' | 'corpus';

export interface WorkspaceNavItem {
  id: WorkspaceSection;
  label: string;
  description: string;
}

export const WORKSPACE_NAV_ITEMS: readonly WorkspaceNavItem[] = [
  { id: 'home', label: 'Home', description: 'Workspace summary and recent corpus activity' },
  { id: 'attendance', label: 'Attendance', description: 'Daily submission cadence and active days' },
  { id: 'tasks', label: 'Tasks', description: 'Queue status and review checklist' },
  { id: 'performance', label: 'Performance', description: 'Volume, throughput, and completion metrics' },
  { id: 'corpus', label: 'Corpus', description: 'Upload archives, manage table, and CLI keys' },
] as const;

export function resolveWorkspaceSectionFromHash(hash: string | null | undefined): WorkspaceSection {
  const normalized = String(hash || '')
    .replace(/^#\/?/, '')
    .trim()
    .toLowerCase();
  if (
    normalized === 'home' ||
    normalized === 'attendance' ||
    normalized === 'tasks' ||
    normalized === 'performance' ||
    normalized === 'corpus'
  ) {
    return normalized;
  }
  return 'home';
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
  totalBytes: number;
}

export function buildAttendanceSummary(
  rows: WorkspaceUploadSummaryRow[],
  options: { days?: number; nowMs?: number } = {}
): {
  daysWindow: number;
  activeDaysCount: number;
  totalSubmissions: number;
  currentStreakDays: number;
  buckets: DailyAttendanceBucket[];
} {
  const daysWindow = Math.max(1, Math.min(options.days ?? 30, 90));
  const nowMs = options.nowMs ?? Date.now();
  const msPerDay = 86_400_000;
  const activeRows = rows.filter((r) => !r.is_trashed && r.status !== 'failed');

  const countByDate = new Map<string, { count: number; totalBytes: number }>();
  for (const r of activeRows) {
    const ms = Date.parse(r.created_at);
    if (!Number.isFinite(ms)) continue;
    const dateKey = new Date(ms).toISOString().slice(0, 10);
    const prev = countByDate.get(dateKey) ?? { count: 0, totalBytes: 0 };
    prev.count += 1;
    prev.totalBytes += Number(r.file_size_bytes || 0);
    countByDate.set(dateKey, prev);
  }

  const buckets: DailyAttendanceBucket[] = [];
  let activeDaysCount = 0;
  let totalSubmissions = 0;

  for (let i = daysWindow - 1; i >= 0; i -= 1) {
    const dateKey = new Date(nowMs - i * msPerDay).toISOString().slice(0, 10);
    const entry = countByDate.get(dateKey) ?? { count: 0, totalBytes: 0 };
    if (entry.count > 0) {
      activeDaysCount += 1;
      totalSubmissions += entry.count;
    }
    buckets.push({
      dateKey,
      count: entry.count,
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
    totalSubmissions,
    currentStreakDays,
    buckets,
  };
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
  totalBytes: number;
  avgBytes: number;
  last7DaysCount: number;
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

  for (const r of active) {
    totalBytes += Number(r.file_size_bytes || 0);
    const ms = Date.parse(r.created_at);
    if (Number.isFinite(ms) && ms >= sevenDaysAgo) {
      last7DaysCount += 1;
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

  return {
    totalActive,
    queuedCount,
    inTrainingCount,
    completedCount,
    needsFixCount,
    qualityCheckCount,
    completionRatePct,
    totalBytes,
    avgBytes,
    last7DaysCount,
  };
}
