import React from 'react';
import { Calendar, CheckCircle2, Clock, Download } from 'lucide-react';
import {
  formatWorkTaskStatusLabel,
  WORK_ATTENDANCE_STATUS_OPTIONS,
  WORK_TASK_STATUS_OPTIONS,
  type WorkAttendanceStatus,
} from '../../../lib/workspaceWork';
import { formatWorkAttachmentBytes } from '../workSection.model';
import type { WorkHistoryPaneProps } from '../workSection.types';

export const WorkHistoryPane: React.FC<WorkHistoryPaneProps> = ({
  activeTab,
  labels,
  todayKey,
  isMarkedToday,
  myTodayAttendance,
  attendanceStatus,
  attendanceNote,
  markingAttendance,
  attendanceBanner,
  canReviewTeamWork,
  userId,
  taskScopeFilter,
  visibleTasks,
  updatingTaskId,
  unified,
  onAttendanceStatusChange,
  onAttendanceNoteChange,
  onMarkAttendance,
  onTaskScopeFilterChange,
  onUpdateTaskStatus,
  onDownloadAttachment,
}) => {
  if (activeTab === 'attendance-marked') {
    return (
      <div className="max-w-[660px] space-y-5 min-w-0">
        <h2 className="text-lg font-bold tracking-tight text-black">
          {labels.attendanceMarkedHeading}
        </h2>

        <div className="rounded-2xl border border-zinc-200 bg-white p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {isMarkedToday ? (
                <CheckCircle2 className="w-5 h-5 text-black shrink-0" />
              ) : (
                <Clock className="w-5 h-5 text-zinc-500 shrink-0" />
              )}
              <div>
                <p className="text-sm font-bold text-black">
                  {isMarkedToday ? `Marked for ${todayKey}` : `Not yet marked for ${todayKey}`}
                </p>
                <p className="text-xs text-zinc-500">
                  {myTodayAttendance
                    ? `Status: ${myTodayAttendance.status.replace('_', ' ')} · Recorded at ${new Date(
                        myTodayAttendance.marked_at
                      ).toLocaleTimeString()}`
                    : 'Mark your presence for today or submit a task to log attendance.'}
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                isMarkedToday
                  ? 'bg-[#09090B] text-white'
                  : 'border border-zinc-200 bg-[#FAFAFA] text-zinc-600'
              }`}
            >
              {isMarkedToday ? 'Marked' : 'Pending'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] gap-3 pt-2 border-t border-zinc-100">
            <select
              value={attendanceStatus}
              onChange={(e) => onAttendanceStatusChange(e.target.value as WorkAttendanceStatus)}
              className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-black focus:outline-none focus:border-black"
              aria-label="Attendance status"
            >
              {WORK_ATTENDANCE_STATUS_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={attendanceNote}
              onChange={(e) => onAttendanceNoteChange(e.target.value)}
              placeholder="Optional focus note for today..."
              className="h-10 rounded-xl border border-zinc-200 bg-[#FAFAFA] px-3.5 text-xs text-black placeholder:text-zinc-400 focus:outline-none focus:border-black"
            />
          </div>

          <button
            type="button"
            disabled={markingAttendance}
            onClick={onMarkAttendance}
            className="w-full h-11 rounded-xl bg-[#09090B] hover:bg-zinc-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
          >
            {markingAttendance
              ? 'Saving...'
              : isMarkedToday
              ? 'Update Today’s Attendance'
              : 'Mark Attendance Today'}
          </button>

          {attendanceBanner && <p className="text-xs text-zinc-700">{attendanceBanner.text}</p>}
        </div>
      </div>
    );
  }

  if (activeTab === 'task-history') {
    return (
      <div className="max-w-[740px] space-y-4 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold tracking-tight text-black">
            {labels.taskHistoryHeading}
          </h2>
          {canReviewTeamWork && (
            <div className="inline-flex items-center p-0.5 rounded-lg border border-zinc-200 bg-[#F7F7F7]">
              {(['mine', 'all'] as const).map((scope) => (
                <button
                  key={scope}
                  type="button"
                  onClick={() => onTaskScopeFilterChange(scope)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                    taskScopeFilter === scope
                      ? 'bg-[#09090B] text-white'
                      : 'text-zinc-600 hover:text-black'
                  }`}
                >
                  {scope === 'mine' ? 'My Tasks' : 'All Submissions'}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden">
          {visibleTasks.length === 0 ? (
            <div className="p-6 text-xs text-zinc-500">
              No tasks submitted yet. Open Submit Task to log your first update.
            </div>
          ) : (
            <div className="divide-y divide-zinc-100">
              {visibleTasks.map((task) => (
                <div key={task.id} className="p-5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-black">
                      {task.submitter_name} ·{' '}
                      <span className="font-normal text-zinc-500 tabular-nums">
                        {new Date(task.created_at).toLocaleString()}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded border border-zinc-200 bg-[#FAFAFA] text-[11px] font-medium text-black">
                      {formatWorkTaskStatusLabel(task.status)}
                    </span>
                  </div>

                  {task.notes && (
                    <p className="text-xs text-zinc-700 whitespace-pre-wrap leading-relaxed">
                      {task.notes}
                    </p>
                  )}

                  {Array.isArray(task.attachments) && task.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-0.5">
                      {task.attachments.map((att, idx) => (
                        <button
                          key={`${att.name}-${idx}`}
                          type="button"
                          onClick={() => onDownloadAttachment(att)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-200 bg-[#FAFAFA] hover:border-black text-[11px] font-medium text-black cursor-pointer"
                        >
                          <Download className="w-3 h-3 text-zinc-600 shrink-0" />
                          <span className="max-w-[180px] truncate">{att.name}</span>
                          <span className="text-zinc-400 tabular-nums">
                            {formatWorkAttachmentBytes(att.size_bytes)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {canReviewTeamWork && task.submitted_by !== userId && (
                    <div className="pt-1 flex flex-wrap items-center gap-1.5">
                      {WORK_TASK_STATUS_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={updatingTaskId === task.id || task.status === opt.id}
                          onClick={() => onUpdateTaskStatus(task.id, opt.id)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors disabled:opacity-50 ${
                            task.status === opt.id
                              ? 'bg-[#09090B] text-white'
                              : 'border border-zinc-200 bg-white text-zinc-700 hover:border-black'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[740px] space-y-5 min-w-0">
      <h2 className="text-lg font-bold tracking-tight text-black">
        {labels.attendanceHistoryHeading}
      </h2>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="p-4 rounded-2xl border border-zinc-200 bg-white">
          <p className="text-[11px] font-medium text-zinc-500">Total Attendance</p>
          <p className="mt-1.5 text-2xl font-bold text-black tabular-nums">
            {unified.totalAttendanceDays}
          </p>
        </div>
        <div className="p-4 rounded-2xl border border-zinc-200 bg-white">
          <p className="text-[11px] font-medium text-zinc-500">Total Task Days</p>
          <p className="mt-1.5 text-2xl font-bold text-black tabular-nums">
            {unified.totalTaskDays}
          </p>
        </div>
        <div className="p-4 rounded-2xl border border-zinc-200 bg-white">
          <p className="text-[11px] font-medium text-zinc-500">Current Streak</p>
          <p className="mt-1.5 text-2xl font-bold text-black tabular-nums">
            {unified.currentStreakDays}d
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-100 bg-[#FAFAFA] flex items-center justify-between">
          <span className="text-xs font-bold text-black">Daily Attendance Log</span>
          <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
            <Calendar className="w-3 h-3" />
            <span>Synced with Home overview</span>
          </span>
        </div>
        {unified.attendanceHistoryEntries.length === 0 ? (
          <div className="p-6 text-xs text-zinc-500">
            No attendance records yet. Mark attendance or submit a task to record your first day.
          </div>
        ) : (
          <div className="divide-y divide-zinc-100">
            {unified.attendanceHistoryEntries.map((entry) => (
              <div
                key={entry.dateKey}
                className="px-5 py-3 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-black tabular-nums">{entry.dateKey}</p>
                  <p className="text-[11px] text-zinc-500 truncate mt-0.5">{entry.detail}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-zinc-400">{entry.source}</span>
                  <span className="px-2 py-0.5 rounded border border-zinc-200 bg-[#FAFAFA] text-[11px] font-medium text-black">
                    {entry.statusLabel}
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
