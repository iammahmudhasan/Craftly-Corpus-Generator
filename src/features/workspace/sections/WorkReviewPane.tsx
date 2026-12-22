import React, { useState } from 'react';
import { CheckCheck } from 'lucide-react';
import type { WorkSectionController } from '../workSection.controller';
import { formatRange } from '../workSection.model';
import { formatWorkLeaveStatusLabel, formatWorkLeaveTypeLabel, formatWorkTaskStatusLabel } from '../workspace.model';
import type { WorkTaskRecord } from '../workspace.types';
import { daysText } from './WorkLeavePane';
import { Attachments, Banner, Empty, FIELD, SMALL_DARK, SMALL_LIGHT, StatusBadge, sentAt } from './workUi';

const TaskCard: React.FC<{ task: WorkTaskRecord; ctrl: WorkSectionController; decided?: boolean }> = ({ task, ctrl, decided = false }) => {
  const [asking, setAsking] = useState(false);
  const [changing, setChanging] = useState(false);
  const [note, setNote] = useState('');
  const busy = ctrl.updatingTaskId !== null;
  const decide = async (status: 'accepted' | 'needs_revision', text = '') => {
    if (await ctrl.handleUpdateTaskStatus(task.id, status, text)) {
      setAsking(false);
      setChanging(false);
      setNote('');
    }
  };

  return (
    <li className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-black">{task.submitter_name}</p>
          <p className="mt-0.5 text-[13px] tabular-nums text-zinc-600">{sentAt(task.created_at)}{task.as_intern && ' · as an intern'}</p>
        </div>
        <StatusBadge status={task.status} label={formatWorkTaskStatusLabel(task.status)} />
      </div>
      {task.notes && <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-black">{task.notes}</p>}
      <Attachments files={task.attachments} onOpen={(f) => void ctrl.handleDownloadWorkAttachment(f)} />
      {task.review_note && <p className="mt-3 whitespace-pre-wrap break-words rounded-xl bg-zinc-100 px-4 py-3 text-[13px] leading-relaxed text-black">{task.review_note}</p>}

      {asking ? (
        <div className="mt-4">
          <textarea autoFocus rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should they change?" aria-label="What should they change?" className={`${FIELD} resize-y py-3 leading-relaxed`} />
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={busy || !note.trim()} onClick={() => void decide('needs_revision', note.trim())} className={SMALL_DARK}>Send back</button>
            <button type="button" disabled={busy} onClick={() => setAsking(false)} className={SMALL_LIGHT}>Cancel</button>
          </div>
        </div>
      ) : decided && !changing ? (
        <button type="button" onClick={() => setChanging(true)} className="mt-3 h-9 cursor-pointer text-[13px] font-medium text-black underline underline-offset-4">Change decision</button>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" disabled={busy || task.status === 'accepted'} onClick={() => void decide('accepted')} className={SMALL_DARK}>Accept</button>
          <button type="button" disabled={busy} onClick={() => setAsking(true)} className={SMALL_LIGHT}>Ask for changes</button>
        </div>
      )}
    </li>
  );
};

/** What the unit sent in. The database decides which rows a reviewer gets (docs/decisions/0025). */
export const WorkReviewPane: React.FC<{ ctrl: WorkSectionController }> = ({ ctrl }) => {
  const queue = ctrl.queue;
  if (!queue) return null;
  const waiting = queue.tasks.length + queue.leaves.length;
  const decided = queue.decidedTasks.length + queue.decidedLeaves.length;
  const busy = ctrl.updatingLeaveId !== null;

  return (
    <div className="space-y-6">
      <Banner banner={ctrl.reviewBanner ?? (ctrl.leaveBanner?.kind === 'err' ? ctrl.leaveBanner : null) ?? (ctrl.downloadError ? { kind: 'err', text: ctrl.downloadError } : null)} />
      {waiting === 0 && <Empty icon={CheckCheck} title="Nothing waits for you" text="New work and leave requests appear here, and you get a notification." />}

      {queue.leaves.length > 0 && (
        <section aria-label="Leave requests">
          <h2 className="text-sm font-semibold text-black">Leave requests</h2>
          <ul className="mt-3 space-y-3">
            {queue.leaves.map((req) => (
              <li key={req.id} className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
                <p className="truncate text-sm font-semibold text-black">{req.requester_name}</p>
                <p className="mt-0.5 text-[13px] text-zinc-600">{formatRange(req.start_date, req.end_date)} · {daysText(req.start_date, req.end_date)} · {formatWorkLeaveTypeLabel(req.leave_type)}</p>
                <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-black">{req.reason}</p>
                <div className="mt-4 flex gap-2">
                  <button type="button" disabled={busy} onClick={() => void ctrl.handleUpdateLeaveStatus(req.id, 'approved')} className={SMALL_DARK}>Approve</button>
                  <button type="button" disabled={busy} onClick={() => void ctrl.handleUpdateLeaveStatus(req.id, 'declined')} className={SMALL_LIGHT}>Decline</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {queue.tasks.length > 0 && (
        <section aria-label="Submitted work">
          <h2 className="text-sm font-semibold text-black">Submitted work</h2>
          <ul className="mt-3 space-y-3">{queue.tasks.map((task) => <TaskCard key={task.id} task={task} ctrl={ctrl} />)}</ul>
        </section>
      )}

      {decided > 0 && (
        <details>
          <summary className="cursor-pointer py-2 text-sm font-semibold text-black">Decided ({decided})</summary>
          <ul className="mt-2 space-y-3">
            {queue.decidedLeaves.map((req) => (
              <li key={req.id} className="flex items-start justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-black">{req.requester_name}</p>
                  <p className="mt-0.5 text-[13px] text-zinc-600">{formatWorkLeaveTypeLabel(req.leave_type)} leave · {formatRange(req.start_date, req.end_date)}</p>
                </div>
                <StatusBadge status={req.status} label={formatWorkLeaveStatusLabel(req.status)} />
              </li>
            ))}
            {queue.decidedTasks.map((task) => <TaskCard key={task.id} task={task} ctrl={ctrl} decided />)}
          </ul>
        </details>
      )}
    </div>
  );
};
