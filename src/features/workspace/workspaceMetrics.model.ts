import {
  buildAttendanceSummary,
  buildPerformanceMetrics,
  type PerformanceGraphPoint,
  type WorkspaceUploadSummaryRow,
} from '../../lib/workspaceNav';
import { formatWorkDateKey, getTodayDateKey } from './workspace.model';
import type {
  UnifiedHomeWorkMetrics,
  UploadDay,
  WorkAttendanceRecord,
  WorkAttendanceStatus,
  WorkTaskRecord,
} from './workspace.types';

/** Merges corpus uploads, submitted work tasks, and attendance check-ins into Home metrics. */
export function mergeWorkIntoHomeMetrics(options: {
  uploadRows: WorkspaceUploadSummaryRow[];
  workTasks: WorkTaskRecord[];
  attendanceRecords: WorkAttendanceRecord[];
  currentUserId?: string | null;
  /**
   * The member's own upload days. With them, days and streaks are counted from these and not from
   * uploadRows: those are the newest 150 only, and everybody's for a CEO.
   */
  uploadDays?: UploadDay[];
  nowMs?: number;
}): UnifiedHomeWorkMetrics {
  const nowMs = options.nowMs ?? Date.now();
  const baseMetrics = buildPerformanceMetrics(options.uploadRows, { nowMs });
  const baseAttendance14 = buildAttendanceSummary(options.uploadRows, { days: 14, nowMs });
  const baseAttendance30 = buildAttendanceSummary(options.uploadRows, { days: 30, nowMs });

  const scopedTasks = options.currentUserId
    ? options.workTasks.filter((t) => t.submitted_by === options.currentUserId)
    : options.workTasks;
  const scopedAttendance = options.currentUserId
    ? options.attendanceRecords.filter((a) => a.user_id === options.currentUserId)
    : options.attendanceRecords;

  type AttendanceDayBucketEntry = {
    hasCheckIn: boolean;
    checkInStatus?: WorkAttendanceStatus;
    checkInNote?: string;
    taskCount: number;
    uploadCount: number;
  };
  const attendanceDayMap = new Map<string, AttendanceDayBucketEntry>();

  const ensureDay = (dateKey: string): AttendanceDayBucketEntry => {
    const existing = attendanceDayMap.get(dateKey);
    if (existing) return existing;
    const fresh: AttendanceDayBucketEntry = { hasCheckIn: false, taskCount: 0, uploadCount: 0 };
    attendanceDayMap.set(dateKey, fresh);
    return fresh;
  };

  const ownDays = options.uploadDays;
  const taskDaysSet = new Set<string>();
  for (const d of ownDays ?? []) {
    ensureDay(d.day).uploadCount += d.uploads;
    if (d.finished > 0) taskDaysSet.add(d.day);
  }

  for (const row of ownDays ? [] : options.uploadRows) {
    if (row.is_trashed || row.status === 'failed') continue;
    const dk = formatWorkDateKey(row.created_at);
    if (!dk) continue;
    ensureDay(dk).uploadCount += 1;
  }

  for (const row of ownDays ? [] : options.uploadRows) {
    if (row.is_trashed || row.status === 'failed') continue;
    const ts = String(row.training_status || '').toLowerCase();
    const qs = String(row.quality_status || '').toLowerCase();
    const st = String(row.status || '').toLowerCase();
    if (st === 'completed' || ts === 'completed' || qs === 'quality_passed') {
      const dk = formatWorkDateKey(row.created_at);
      if (dk) taskDaysSet.add(dk);
    }
  }

  let acceptedTasksCount = 0;
  for (const task of scopedTasks) {
    const dk = formatWorkDateKey(task.created_at);
    if (dk) {
      ensureDay(dk).taskCount += 1;
      if (task.status !== 'needs_revision') {
        taskDaysSet.add(dk);
      }
    }
    if (task.status === 'accepted') {
      acceptedTasksCount += 1;
    }
  }

  for (const att of scopedAttendance) {
    const dk = formatWorkDateKey(att.attendance_date);
    if (!dk) continue;
    const day = ensureDay(dk);
    day.hasCheckIn = true;
    day.checkInStatus = att.status;
    day.checkInNote = att.note;
  }

  const msPerDay = 86_400_000;
  let activeDays30Count = 0;
  for (let i = 29; i >= 0; i -= 1) {
    const dk = getTodayDateKey(nowMs - i * msPerDay);
    if (attendanceDayMap.has(dk)) activeDays30Count += 1;
  }

  const last14Keys: string[] = [];
  for (let i = 13; i >= 0; i -= 1) {
    last14Keys.push(getTodayDateKey(nowMs - i * msPerDay));
  }
  const counts14 = last14Keys.map((dk) => {
    const entry = attendanceDayMap.get(dk);
    return entry ? entry.uploadCount + entry.taskCount + (entry.hasCheckIn ? 1 : 0) : 0;
  });
  const active14Days = counts14.filter((c) => c > 0).length;
  const maxDailyCount = Math.max(1, ...counts14);
  const totalCombinedWork = baseMetrics.totalActive + scopedTasks.length + scopedAttendance.length;

  const series: PerformanceGraphPoint[] = last14Keys.map((dk, idx) => {
    const count = counts14[idx];
    const hasVerified = taskDaysSet.has(dk);
    const activityRatio = count / maxDailyCount;
    const verifiedBonus = hasVerified ? 15 : 0;
    const rawSignal =
      totalCombinedWork === 0
        ? baseAttendance14.buckets[idx]
          ? baseMetrics.series[idx]?.signal ?? 50
          : 50
        : Math.min(96, Math.max(18, Math.round(35 + activityRatio * 48 + verifiedBonus)));
    return {
      dateKey: dk,
      signal: rawSignal,
      count,
    };
  });

  let currentStreakDays = 0;
  for (let i = 0; i < 400; i += 1) {
    const dk = getTodayDateKey(nowMs - i * msPerDay);
    if (attendanceDayMap.has(dk)) {
      currentStreakDays += 1;
    } else if (i > 0) {
      break;
    }
  }

  const activeDayRatio = Math.min(1, (ownDays ? active14Days : Math.max(active14Days, baseAttendance14.activeDaysCount)) / 14);
  const completedCombined = baseMetrics.completedCount + scopedTasks.length;
  const totalTasksAndUploads = baseMetrics.totalActive + scopedTasks.length;
  const taskRatio =
    totalTasksAndUploads > 0
      ? (completedCombined + baseMetrics.inTrainingCount * 0.5) / totalTasksAndUploads
      : scopedAttendance.length > 0
        ? 0.65
        : 0;

  const performanceSignalPct =
    totalCombinedWork === 0
      ? 0
      : Math.min(100, Math.max(12, Math.round(activeDayRatio * 45 + taskRatio * 55)));

  const attendanceHistoryEntries = Array.from(attendanceDayMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, ownDays ? 800 : 45)
    .map(([dateKey, info]) => {
      const hasActivity = info.uploadCount + info.taskCount > 0;
      const source: 'Check-In + Work' | 'Check-In' | 'Corpus / Task' =
        info.hasCheckIn && hasActivity
          ? 'Check-In + Work'
          : info.hasCheckIn
            ? 'Check-In'
            : 'Corpus / Task';
      const statusLabel = info.checkInStatus
        ? info.checkInStatus === 'remote'
          ? 'Remote'
          : info.checkInStatus === 'half_day'
            ? 'Half day'
            : 'Present'
        : 'Active';
      const parts: string[] = [];
      if (info.hasCheckIn) {
        parts.push(info.checkInNote?.trim() || 'Daily attendance marked');
      }
      if (info.taskCount > 0) {
        parts.push(`${info.taskCount} task submission${info.taskCount === 1 ? '' : 's'}`);
      }
      if (info.uploadCount > 0) {
        parts.push(`${info.uploadCount} corpus upload${info.uploadCount === 1 ? '' : 's'}`);
      }
      return {
        dateKey,
        source,
        statusLabel,
        detail: parts.join(' · ') || 'Workspace activity recorded',
      };
    });

  return {
    totalAttendanceDays: ownDays ? attendanceDayMap.size : Math.max(attendanceDayMap.size, baseMetrics.distinctActiveDays),
    totalTaskDays: ownDays ? taskDaysSet.size : Math.max(taskDaysSet.size, baseMetrics.distinctTaskDays),
    performanceSignalPct:
      scopedTasks.length === 0 && scopedAttendance.length === 0
        ? baseMetrics.performanceSignalPct
        : performanceSignalPct,
    activeDays30Count: ownDays ? activeDays30Count : Math.max(activeDays30Count, baseAttendance30.activeDaysCount),
    currentStreakDays: ownDays ? currentStreakDays : Math.max(currentStreakDays, baseAttendance30.currentStreakDays),
    completionRatePct: baseMetrics.completionRatePct,
    totalActiveUploads: baseMetrics.totalActive,
    totalSubmittedTasks: scopedTasks.length,
    acceptedTasksCount,
    series:
      !ownDays && scopedTasks.length === 0 && scopedAttendance.length === 0 ? baseMetrics.series : series,
    attendanceHistoryEntries,
  };
}
