import React, { useState } from 'react';
import { ChevronRight, RefreshCw, Search } from 'lucide-react';
import { ADMIN_TASK_FILTERS, REVIEW_STATUS_LABELS, REVIEW_STATUS_TONE } from '../../tasksAdmin.constants';
import { useCodingTaskAdmin } from '../../tasksAdmin.controller';
import type { AdminCodingTask } from '../../tasksAdmin.types';
import { CodingTaskContributorsTable } from './CodingTaskContributorsTable';
import { CodingTaskReviewView } from './CodingTaskReviewView';

const STATUS_TONE: Record<string, string> = {
  pending: 'bg-zinc-100 text-zinc-600',
  validating: 'bg-violet-50 text-violet-700',
  accepted: 'bg-sky-50 text-sky-700',
  rejected: 'bg-rose-50 text-rose-700',
};
const STATUS_LABEL: Record<string, string> = { pending: 'Waiting', validating: 'Checking', accepted: 'Passed checks', rejected: 'Failed checks' };

const TaskRow: React.FC<{ t: AdminCodingTask; onOpen: () => void }> = ({ t, onOpen }) => (
  <li>
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-zinc-50 cursor-pointer">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <code className="truncate text-[12.5px] font-semibold text-black">{t.task_id}</code>
          <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${STATUS_TONE[t.status]}`}>{STATUS_LABEL[t.status] ?? t.status}</span>
          {t.status === 'accepted' && (
            <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${REVIEW_STATUS_TONE[t.review_status]}`}>{REVIEW_STATUS_LABELS[t.review_status]}</span>
          )}
          {t.tier && <span className="rounded-full bg-black px-2 py-0.5 text-[10.5px] font-semibold text-white">Tier {t.tier}</span>}
        </div>
        <p className="mt-0.5 truncate text-[11.5px] text-zinc-500">
          {t.uploader_name} · {t.kind ?? 'task'} · {t.statement_language ?? '—'} · {t.f2p_count ?? 0} f→p, {t.hidden_count ?? 0} hidden · {t.source_files ?? 0} files,{' '}
          {t.source_lines ?? 0} lines · {new Date(t.created_at).toLocaleDateString()}
        </p>
        {t.rejection_reason && <p className="mt-0.5 truncate text-[11.5px] text-rose-700">{t.rejection_reason}</p>}
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
    </button>
  </li>
);

/** Admin view of every coding task: totals, filters, contributors and the review workspace. */
export const CodingTasksAdminPanel: React.FC<{ refreshKey?: number }> = ({ refreshKey = 0 }) => {
  const a = useCodingTaskAdmin(refreshKey);
  const [openId, setOpenId] = useState<string | null>(null);
  const [view, setView] = useState<'tasks' | 'contributors'>('tasks');
  const tasks = a.data?.tasks ?? [];
  const totals = a.data?.totals;
  const openIndex = tasks.findIndex((t) => t.task_id === openId);
  const open = openIndex >= 0 ? tasks[openIndex] : null;

  if (open) {
    const next = tasks.slice(openIndex + 1).find((t) => t.status === 'accepted' && t.review_status === 'unreviewed');
    return (
      <CodingTaskReviewView
        task={open}
        nextTaskId={next?.task_id ?? null}
        onBack={() => setOpenId(null)}
        onOpen={setOpenId}
        onSaved={() => void a.refresh()}
      />
    );
  }

  const tiles = [
    { label: 'To review', value: totals?.review_queue, tone: 'text-violet-700' },
    { label: 'Approved', value: totals?.approved, tone: 'text-emerald-700' },
    { label: 'Approved tier B+', value: totals?.approved_tier_b },
    { label: 'Needs fix', value: totals?.needs_fix, tone: 'text-amber-700' },
    { label: 'Failed checks', value: totals?.rejected, tone: 'text-rose-700' },
    { label: 'All tasks', value: totals?.all },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-100 sm:grid-cols-3 lg:grid-cols-6">
        {tiles.map((t) => (
          <div key={t.label} className="bg-white px-4 py-3">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-zinc-400">{t.label}</p>
            <p className={`mt-0.5 text-lg font-bold tabular-nums ${t.tone ?? 'text-black'}`}>{t.value ?? '—'}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg bg-zinc-100 p-0.5">
          {(['tasks', 'contributors'] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={`h-7 rounded-md px-3 text-[12px] font-semibold capitalize cursor-pointer ${view === v ? 'bg-white text-black shadow-xs' : 'text-zinc-500 hover:text-black'}`}
            >
              {v === 'tasks' ? 'Tasks' : 'Members'}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void a.refresh()}
          className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-semibold text-zinc-700 hover:border-black cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${a.loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {a.error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">{a.error}</p>}

      {view === 'contributors' ? (
        <CodingTaskContributorsTable rows={a.data?.contributors ?? []} />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
          <div className="flex flex-col gap-2 border-b border-zinc-100 px-3 py-2.5 lg:flex-row lg:items-center">
            <div className="flex gap-1 overflow-x-auto">
              {ADMIN_TASK_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => a.setFilter(f.id)}
                  className={`h-7 shrink-0 rounded-md px-2.5 text-[12px] font-semibold cursor-pointer ${
                    a.filter === f.id ? 'bg-black text-white' : 'text-zinc-600 hover:bg-zinc-100 hover:text-black'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <label className="relative lg:ml-auto lg:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                value={a.query}
                onChange={(e) => a.setQuery(e.target.value)}
                placeholder="Task id or contributor"
                className="h-8 w-full rounded-lg border border-zinc-200 bg-[#FAFAFA] pl-8 pr-3 text-[12px] text-black focus:border-black focus:outline-none"
              />
            </label>
          </div>
          <p className="px-4 py-2 text-[11.5px] text-zinc-500">
            {a.loading ? 'Loading…' : `${a.data?.matched ?? 0} task(s)${(a.data?.matched ?? 0) > tasks.length ? `, showing ${tasks.length}` : ''}`}
            {a.filter === 'queue' && ' · oldest first'}
          </p>
          <ul className="divide-y divide-zinc-100 border-t border-zinc-100">
            {tasks.map((t) => (
              <TaskRow key={t.task_id} t={t} onOpen={() => setOpenId(t.task_id)} />
            ))}
            {!a.loading && tasks.length === 0 && <li className="px-4 py-6 text-center text-[12.5px] text-zinc-500">Nothing here.</li>}
          </ul>
        </div>
      )}
    </div>
  );
};
