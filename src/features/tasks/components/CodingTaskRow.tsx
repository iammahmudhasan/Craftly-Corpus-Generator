import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { TASK_STATUS_LABELS } from '../tasks.constants';
import { taskFixHints } from '../tasks.model';
import type { MyCodingTask } from '../tasks.types';

const STATUS_TONE: Record<string, string> = {
  pending: 'bg-zinc-100 text-zinc-700',
  validating: 'bg-violet-50 text-violet-700',
  accepted: 'bg-emerald-50 text-emerald-700',
  rejected: 'bg-rose-50 text-rose-700',
};

export const CodingTaskRow: React.FC<{ task: MyCodingTask }> = ({ task }) => {
  const hints = task.status === 'rejected' ? taskFixHints(task) : [];
  const [open, setOpen] = useState(false);
  const canOpen = hints.length > 0 || task.checks.length > 0;
  const tests = [`${task.f2p_count ?? 0} fail→pass`, `${task.p2p_count ?? 0} pass→pass`, `${task.hidden_count ?? 0} hidden`].join(' · ');

  return (
    <li className="px-4 py-3">
      <button
        type="button"
        onClick={() => canOpen && setOpen((v) => !v)}
        className="flex w-full items-start gap-2 text-left cursor-pointer"
        aria-expanded={open}
      >
        {canOpen ? (
          open ? <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400" /> : <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400" />
        ) : (
          <span className="w-3.5 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <code className="truncate text-[12.5px] font-semibold text-black">{task.task_id}</code>
            <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${STATUS_TONE[task.status] ?? STATUS_TONE.pending}`}>
              {TASK_STATUS_LABELS[task.status] ?? task.status}
            </span>
            {task.tier && <span className="rounded-full bg-black px-2 py-0.5 text-[10.5px] font-semibold text-white">Tier {task.tier}</span>}
          </div>
          <p className="mt-0.5 text-[11.5px] text-zinc-500">
            {tests}
            {task.source_files ? ` · ${task.source_files} files, ${task.source_lines ?? 0} lines` : ''}
            {' · '}
            {new Date(task.created_at).toLocaleString()}
          </p>
          {hints.length > 0 && !open && (
            <p className="mt-1 text-[12px] text-rose-700">
              {hints.length} check{hints.length > 1 ? 's' : ''} failed: {hints.map((h) => h.id).join(', ')}. Open for fixes.
            </p>
          )}
        </div>
      </button>

      {open && (
        <div className="mt-2 ml-5.5 space-y-2">
          {hints.map((h) => (
            <div key={`${h.id}:${h.name}`} className="rounded-lg border border-rose-100 bg-rose-50/60 px-3 py-2">
              <p className="text-[12px] font-semibold text-rose-800">
                {h.id} — {h.name}
              </p>
              {h.detail && <p className="mt-0.5 break-words font-mono text-[11px] text-rose-700">{h.detail}</p>}
              <p className="mt-1 text-[12px] leading-snug text-zinc-700">{h.hint}</p>
            </div>
          ))}
          {task.checks.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {task.checks.map((c) => (
                <li
                  key={`${c.id}:${c.name}`}
                  title={c.detail ?? c.name}
                  className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold ${
                    c.status === 'pass' ? 'bg-emerald-50 text-emerald-700' : c.status === 'fail' ? 'bg-rose-50 text-rose-700' : 'bg-zinc-100 text-zinc-500'
                  }`}
                >
                  {c.id} {c.status}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
};
