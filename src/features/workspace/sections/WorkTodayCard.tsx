import React, { useState } from 'react';
import { Building2, Check, Clock3, House, Loader2, type LucideIcon } from 'lucide-react';
import type { WorkSectionController } from '../workSection.controller';
import { formatDay } from '../workSection.model';
import { WORK_ATTENDANCE_STATUS_OPTIONS } from '../workspace.constants';
import type { WorkAttendanceStatus } from '../workspace.types';
import { FIELD, SMALL_DARK, SMALL_LIGHT } from './workUi';

const ICONS: Record<WorkAttendanceStatus, LucideIcon> = { present: Building2, remote: House, half_day: Clock3 };
const DONE: Record<WorkAttendanceStatus, string> = { present: 'Present today', remote: 'Remote today', half_day: 'Half day today' };

const Choices: React.FC<{ value: WorkAttendanceStatus | null; busy: boolean; onPick: (status: WorkAttendanceStatus) => void }> = ({ value, busy, onPick }) => (
  <div className="grid grid-cols-3 gap-2">
    {WORK_ATTENDANCE_STATUS_OPTIONS.map(({ id, label }) => {
      const Icon = ICONS[id];
      return (
        <button
          key={id}
          type="button"
          disabled={busy}
          aria-pressed={value === id}
          onClick={() => onPick(id)}
          className={`flex h-[72px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border text-[13px] font-medium transition-colors disabled:cursor-default disabled:opacity-50 ${
            value === id ? 'border-black bg-[#09090B] text-white' : 'border-zinc-300 bg-white text-black hover:border-black'
          }`}
        >
          <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
          {label}
        </button>
      );
    })}
  </div>
);

/** Today's attendance: one tap marks it; after that the card is one line with a way to correct it. */
export const WorkTodayCard: React.FC<{ ctrl: WorkSectionController }> = ({ ctrl }) => {
  const mine = ctrl.myTodayAttendance;
  const [draft, setDraft] = useState<{ status: WorkAttendanceStatus; note: string } | null>(null);
  const busy = ctrl.markingAttendance;

  const save = async () => {
    if (draft && (await ctrl.markAttendance(draft.status, draft.note))) setDraft(null);
  };

  return (
    <section aria-label="Today's attendance" className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
      {mine && !draft && (
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700">
            <Check className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-black">{DONE[mine.status] ?? 'Marked today'}</p>
            <p className="truncate text-[13px] text-zinc-600">
              {new Date(mine.marked_at).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })}
              {mine.note ? ` · ${mine.note}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDraft({ status: mine.status, note: mine.note })}
            className="-mr-2 h-10 cursor-pointer rounded-lg px-2 text-[13px] font-medium text-black underline underline-offset-4"
          >
            Change
          </button>
        </div>
      )}

      {!mine && (
        <>
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-semibold text-black">Mark today's attendance</p>
            {busy ? <Loader2 className="h-4 w-4 animate-spin text-zinc-500" aria-label="Saving" /> : <span className="text-[13px] text-zinc-600">{formatDay(ctrl.todayKey)}</span>}
          </div>
          <Choices value={null} busy={busy} onPick={(status) => void ctrl.markAttendance(status, '')} />
        </>
      )}

      {mine && draft && (
        <>
          <Choices value={draft.status} busy={busy} onPick={(status) => setDraft({ ...draft, status })} />
          <input
            type="text"
            maxLength={500}
            value={draft.note}
            onChange={(e) => setDraft({ ...draft, note: e.target.value })}
            placeholder="Note (optional)"
            aria-label="Attendance note"
            className={`${FIELD} mt-3 h-11`}
          />
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setDraft(null)} disabled={busy} className={SMALL_LIGHT}>Cancel</button>
            <button type="button" onClick={() => void save()} disabled={busy} className={SMALL_DARK}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </>
      )}

      {ctrl.attendanceBanner && <p role="alert" className="mt-3 text-[13px] text-red-700">{ctrl.attendanceBanner.text}</p>}
    </section>
  );
};
