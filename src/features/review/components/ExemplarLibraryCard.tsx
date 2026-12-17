import React, { useState } from 'react';
import { ChevronDown, Star } from 'lucide-react';
import { useExemplarLibrary } from '../reviewCoaching.controller';
import { exemplarTasks } from '../reviewCoaching.model';
import { ReviewCaseViewer } from './ReviewCaseViewer';

/** Anonymous, human-approved example cases for contributors. Hidden until one is featured. */
export const ExemplarLibraryCard: React.FC = () => {
  const { exemplars } = useExemplarLibrary();
  const active = exemplars.filter((e) => e.is_active);
  const tasks = exemplarTasks(active);
  const [task, setTask] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  if (active.length === 0) return null;
  const shown = task ? active.filter((e) => e.task === task) : active;

  return (
    <section aria-label="Example cases" className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white">
      <header className="flex items-start gap-3 border-b border-zinc-100 px-4 py-3.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50">
          <Star className="h-4.5 w-4.5 text-amber-600" />
        </span>
        <div className="min-w-0">
          <h3 className="text-[14px] font-semibold text-black">Example cases</h3>
          <p className="text-[12px] text-zinc-500">Cases reviewers scored 4.5 or higher. Study how they ground claims and handle tools before writing your next batch.</p>
        </div>
      </header>
      {tasks.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto border-b border-zinc-100 px-4 py-2.5">
          {[null, ...tasks].map((t) => (
            <button
              key={t ?? 'all'}
              type="button"
              aria-pressed={task === t}
              onClick={() => setTask(t)}
              className={`h-7 shrink-0 rounded-full border px-3 text-[12px] font-semibold cursor-pointer ${
                task === t ? 'border-black bg-black text-white' : 'border-zinc-200 text-zinc-700'
              }`}
            >
              {t ?? 'All'}
            </button>
          ))}
        </div>
      )}
      <ul className="divide-y divide-zinc-100">
        {shown.map((e) => {
          const open = openId === e.id;
          return (
            <li key={e.id} className="px-4 py-3">
              <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : e.id)} className="flex w-full items-center gap-3 text-left cursor-pointer">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-black">
                    {e.task} · {e.language ?? e.content.language}
                  </span>
                  {e.note && <span className="block truncate text-[12px] text-zinc-500">{e.note}</span>}
                </span>
                <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">{e.overall.toFixed(1)}</span>
                <ChevronDown className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`} />
              </button>
              {open && (
                <div className="mt-3 max-h-[600px] overflow-y-auto rounded-xl border border-zinc-100 p-3">
                  <ReviewCaseViewer reviewCase={e.content} highlights={[]} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};
