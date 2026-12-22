import React from 'react';
import type { WorkSectionController } from '../workSection.controller';
import { formatRange, leaveDays } from '../workSection.model';
import { WORK_LEAVE_TYPE_OPTIONS } from '../workspace.constants';
import { formatWorkLeaveStatusLabel, formatWorkLeaveTypeLabel } from '../workspace.model';
import { Banner, FIELD, PRIMARY, SMALL_LIGHT, StatusBadge } from './workUi';

export const daysText = (start: string, end: string) => {
  const days = leaveDays(start, end);
  return `${days} day${days === 1 ? '' : 's'}`;
};

export const WorkLeavePane: React.FC<{ ctrl: WorkSectionController }> = ({ ctrl }) => (
  <div className="space-y-8">
    <form onSubmit={(e) => void ctrl.handleSubmitLeave(e)} className="space-y-4">
      <fieldset>
        <legend className="text-sm font-semibold text-black">Type of leave</legend>
        <div className="mt-2 grid grid-cols-4 gap-2">
          {WORK_LEAVE_TYPE_OPTIONS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={ctrl.leaveType === id}
              onClick={() => ctrl.setLeaveType(id)}
              className={`h-11 cursor-pointer rounded-xl border text-[13px] font-medium transition-colors ${ctrl.leaveType === id ? 'border-black bg-[#09090B] text-white' : 'border-zinc-300 bg-white text-black hover:border-black'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <label htmlFor="work-leave-start" className="text-sm font-semibold text-black">First day</label>
          <input id="work-leave-start" type="date" required value={ctrl.leaveStartDate} onChange={(e) => ctrl.setLeaveStartDate(e.target.value)} className={`${FIELD} mt-2 h-12 min-w-0 appearance-none !px-3`} />
        </div>
        <div className="min-w-0">
          <label htmlFor="work-leave-end" className="text-sm font-semibold text-black">Last day</label>
          <input id="work-leave-end" type="date" required value={ctrl.leaveEndDate} min={ctrl.leaveStartDate} onChange={(e) => ctrl.setLeaveEndDate(e.target.value)} className={`${FIELD} mt-2 h-12 min-w-0 appearance-none !px-3`} />
        </div>
      </div>

      <div>
        <label htmlFor="work-leave-reason" className="text-sm font-semibold text-black">Reason</label>
        <textarea id="work-leave-reason" rows={3} maxLength={2000} value={ctrl.leaveReason} onChange={(e) => ctrl.setLeaveReason(e.target.value)} placeholder="Why you need it, and who covers your work" className={`${FIELD} mt-2 resize-y py-3 leading-relaxed`} />
      </div>

      <button type="submit" disabled={ctrl.submittingLeave} className={PRIMARY}>
        {ctrl.submittingLeave ? 'Sending…' : leaveDays(ctrl.leaveStartDate, ctrl.leaveEndDate) ? `Ask for ${daysText(ctrl.leaveStartDate, ctrl.leaveEndDate)} off` : 'Ask for leave'}
      </button>
      <Banner banner={ctrl.leaveBanner} />
    </form>

    <section aria-label="Your requests">
      <h2 className="text-sm font-semibold text-black">Your requests</h2>
      {ctrl.myLeaves.length === 0 ? (
        <p className="mt-2 text-[13px] text-zinc-600">You have not asked for leave yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-zinc-100 rounded-2xl border border-zinc-200 bg-white">
          {ctrl.myLeaves.map((req) => (
            <li key={req.id} className="px-4 py-4 sm:px-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-black">{formatRange(req.start_date, req.end_date)}</p>
                  <p className="mt-0.5 text-[13px] text-zinc-600">{formatWorkLeaveTypeLabel(req.leave_type)} · {daysText(req.start_date, req.end_date)}</p>
                </div>
                <StatusBadge status={req.status} label={formatWorkLeaveStatusLabel(req.status)} />
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-zinc-700">{req.reason}</p>
              {req.status === 'pending' && (
                <button type="button" disabled={ctrl.updatingLeaveId !== null} onClick={() => void ctrl.handleUpdateLeaveStatus(req.id, 'cancelled')} className={`${SMALL_LIGHT} mt-3`}>Cancel request</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  </div>
);
