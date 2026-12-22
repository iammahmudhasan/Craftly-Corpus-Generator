import React from 'react';
import {
  formatWorkLeaveStatusLabel,
  formatWorkLeaveTypeLabel,
  WORK_LEAVE_TYPE_OPTIONS,
  type WorkLeaveType,
} from '../../../lib/workspaceWork';
import type { WorkLeavePaneProps } from '../workSection.types';

export const WorkLeavePane: React.FC<WorkLeavePaneProps> = ({
  heading,
  leaveType,
  leaveStartDate,
  leaveEndDate,
  leaveReason,
  submittingLeave,
  leaveBanner,
  leaveRequests,
  userId,
  canReviewTeamWork,
  updatingLeaveId,
  onLeaveTypeChange,
  onLeaveStartDateChange,
  onLeaveEndDateChange,
  onLeaveReasonChange,
  onSubmit,
  onUpdateLeaveStatus,
}) => (
  <div className="max-w-[680px] space-y-6 min-w-0">
    <form onSubmit={onSubmit} className="space-y-4">
      <h2 className="text-lg font-bold tracking-tight text-black">{heading}</h2>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label
            htmlFor="work-leave-type"
            className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1"
          >
            LEAVE TYPE
          </label>
          <select
            id="work-leave-type"
            value={leaveType}
            onChange={(e) => onLeaveTypeChange(e.target.value as WorkLeaveType)}
            className="w-full h-10 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-black focus:outline-none focus:border-black"
          >
            {WORK_LEAVE_TYPE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            htmlFor="work-leave-start"
            className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1"
          >
            START DATE
          </label>
          <input
            id="work-leave-start"
            type="date"
            value={leaveStartDate}
            onChange={(e) => onLeaveStartDateChange(e.target.value)}
            className="w-full h-10 rounded-xl border border-zinc-200 bg-white px-3 text-xs text-black focus:outline-none focus:border-black"
          />
        </div>
        <div>
          <label
            htmlFor="work-leave-end"
            className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1"
          >
            END DATE
          </label>
          <input
            id="work-leave-end"
            type="date"
            value={leaveEndDate}
            min={leaveStartDate}
            onChange={(e) => onLeaveEndDateChange(e.target.value)}
            className="w-full h-10 rounded-xl border border-zinc-200 bg-white px-3 text-xs text-black focus:outline-none focus:border-black"
          />
        </div>
      </div>

      <div>
        <label htmlFor="work-leave-reason" className="block text-xs font-medium text-black">
          Reason
        </label>
        <textarea
          id="work-leave-reason"
          rows={3}
          value={leaveReason}
          onChange={(e) => onLeaveReasonChange(e.target.value)}
          placeholder="Briefly explain leave dates and handoff coverage..."
          className="mt-2 w-full rounded-xl border border-zinc-200 bg-[#FAFAFA] px-4 py-3 text-sm text-black placeholder:text-zinc-400 focus:outline-none focus:border-black resize-y"
        />
      </div>

      <button
        type="submit"
        disabled={submittingLeave}
        className="w-full h-11 rounded-xl bg-[#09090B] hover:bg-zinc-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
      >
        {submittingLeave ? 'Submitting...' : 'Submit Leave Request'}
      </button>

      {leaveBanner && (
        <div className="rounded-xl border border-zinc-200 bg-[#FAFAFA] px-4 py-2.5 text-xs text-black">
          {leaveBanner.text}
        </div>
      )}
    </form>

    <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden">
      <div className="px-5 py-3.5 border-b border-zinc-100 bg-[#FAFAFA] flex items-center justify-between">
        <span className="text-xs font-bold text-black">Leave Requests</span>
        <span className="text-[11px] text-zinc-500 tabular-nums">
          {leaveRequests.length} record{leaveRequests.length === 1 ? '' : 's'}
        </span>
      </div>
      {leaveRequests.length === 0 ? (
        <div className="p-5 text-xs text-zinc-500">No leave requests submitted yet.</div>
      ) : (
        <div className="divide-y divide-zinc-100">
          {leaveRequests.map((req) => {
            const isOwn = Boolean(userId && req.requester_id === userId);
            return (
              <div
                key={req.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-black">
                    {formatWorkLeaveTypeLabel(req.leave_type)} · {req.start_date} → {req.end_date}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-600">{req.reason}</p>
                  <p className="mt-1 text-[11px] text-zinc-400">
                    {req.requester_name} · {formatWorkLeaveStatusLabel(req.status)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {req.status === 'pending' && canReviewTeamWork && !isOwn && (
                    <>
                      <button
                        type="button"
                        disabled={updatingLeaveId === req.id}
                        onClick={() => void onUpdateLeaveStatus(req.id, 'approved')}
                        className="px-2.5 py-1 rounded-md bg-[#09090B] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={updatingLeaveId === req.id}
                        onClick={() => void onUpdateLeaveStatus(req.id, 'declined')}
                        className="px-2.5 py-1 rounded-md border border-zinc-300 bg-white text-[11px] font-medium text-black cursor-pointer disabled:opacity-50"
                      >
                        Decline
                      </button>
                    </>
                  )}
                  {req.status === 'pending' && isOwn && (
                    <button
                      type="button"
                      disabled={updatingLeaveId === req.id}
                      onClick={() => void onUpdateLeaveStatus(req.id, 'cancelled')}
                      className="px-2.5 py-1 rounded-md border border-zinc-200 bg-[#FAFAFA] text-[11px] font-medium text-zinc-700 hover:text-black cursor-pointer disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  </div>
);
