import React from 'react';
import { Briefcase } from 'lucide-react';
import type { WorkSectionController } from '../workSection.controller';
import { formatWorkTaskStatusLabel } from '../workspace.model';
import { Attachments, Banner, Empty, SMALL_DARK, StatusBadge, sentAt } from './workUi';

export const WorkMyWorkPane: React.FC<{ ctrl: WorkSectionController }> = ({ ctrl }) => {
  if (ctrl.myTasks.length === 0) {
    return (
      <Empty icon={Briefcase} title="No work submitted yet" text="What you submit is listed here, with the answer from your reviewer.">
        <button type="button" onClick={() => ctrl.setActiveTab('submit')} className={SMALL_DARK}>Submit work</button>
      </Empty>
    );
  }
  return (
    <div className="space-y-3">
      <Banner banner={ctrl.downloadError ? { kind: 'err', text: ctrl.downloadError } : null} />
      <ul className="space-y-3">
        {ctrl.myTasks.map((task) => (
          <li key={task.id} className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] tabular-nums text-zinc-600">{sentAt(task.created_at)}{task.as_intern && ' · as an intern'}</span>
              <StatusBadge status={task.status} label={formatWorkTaskStatusLabel(task.status)} />
            </div>
            {task.notes && <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-black">{task.notes}</p>}
            <Attachments files={task.attachments} onOpen={(f) => void ctrl.handleDownloadWorkAttachment(f)} />
            {task.review_note && (
              <div className="mt-3 rounded-xl bg-zinc-100 px-4 py-3 text-[13px] leading-relaxed text-black">
                <p className="font-semibold">From your reviewer</p>
                <p className="mt-0.5 whitespace-pre-wrap break-words">{task.review_note}</p>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};
