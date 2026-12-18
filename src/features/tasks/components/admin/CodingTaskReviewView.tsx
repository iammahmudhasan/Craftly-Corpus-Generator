import React from 'react';
import { AlertTriangle, ArrowLeft, Loader2 } from 'lucide-react';
import { REVIEW_STATUS_LABELS, REVIEW_STATUS_TONE } from '../../tasksAdmin.constants';
import { useCodingTaskReview } from '../../tasksAdmin.controller';
import type { AdminCodingTask } from '../../tasksAdmin.types';
import { TaskFileBrowser } from './TaskFileBrowser';
import { TaskReviewForm } from './TaskReviewForm';

interface CodingTaskReviewViewProps {
  task: AdminCodingTask;
  nextTaskId: string | null;
  onBack: () => void;
  onOpen: (taskId: string) => void;
  onSaved: () => void;
}

const Meta: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div>
    <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-zinc-400">{label}</p>
    <p className="mt-0.5 text-[13px] font-semibold text-black">{value}</p>
  </div>
);

/** One task opened for review: statement, files, automatic checks, history and the review form. */
export const CodingTaskReviewView: React.FC<CodingTaskReviewViewProps> = ({ task, nextTaskId, onBack, onOpen, onSaved }) => {
  const r = useCodingTaskReview(task.task_id, onSaved);
  const v = r.view;
  const spec = v?.spec ?? null;
  const disabledReason = !v
    ? 'Loading the package…'
    : v.status !== 'accepted'
      ? 'Only tasks that passed the automatic checks can be reviewed.'
      : v.own_task
        ? 'You uploaded this task, so another admin must review it.'
        : null;

  const save = async (next: boolean) => {
    if ((await r.save()) && next && nextTaskId) onOpen(nextTaskId);
    else if (!next) onBack();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onBack} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-semibold text-zinc-700 hover:border-black cursor-pointer">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to list
        </button>
        <code className="truncate text-[14px] font-bold text-black">{task.task_id}</code>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${REVIEW_STATUS_TONE[task.review_status]}`}>{REVIEW_STATUS_LABELS[task.review_status]}</span>
        {task.tier && <span className="rounded-full bg-black px-2 py-0.5 text-[11px] font-semibold text-white">Tier {task.tier}</span>}
      </div>

      {r.loading && (
        <p className="flex items-center gap-2 text-[13px] text-zinc-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Opening the package…
        </p>
      )}
      {r.error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">{r.error}</p>}
      {v && !v.intact && (
        <p className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
          <AlertTriangle className="h-4 w-4" /> The stored package does not match its recorded hash. Do not approve it.
        </p>
      )}

      {v && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-4">
            <section className="rounded-2xl border border-zinc-200 bg-white px-4 py-3.5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Meta label="Author" value={task.uploader_name} />
                <Meta label="Kind" value={`${spec?.kind ?? task.kind ?? '—'} · ${spec?.difficulty_claim ?? '—'}`} />
                <Meta label="Tests" value={`${task.f2p_count ?? 0} f→p · ${task.p2p_count ?? 0} p→p · ${task.hidden_count ?? 0} hidden`} />
                <Meta label="Repo" value={`${task.source_files ?? 0} files · ${task.source_lines ?? 0} lines`} />
              </div>
              <h3 className="mt-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-zinc-400">
                Statement ({spec?.statement_language ?? task.statement_language ?? '—'})
              </h3>
              <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-relaxed text-black">{spec?.statement ?? 'task.json could not be read.'}</p>
              {task.source_ref && <p className="mt-2 text-[11.5px] text-zinc-400">Source: {task.source_ref}</p>}
            </section>
            <TaskFileBrowser files={v.files} />
          </div>

          <div className="space-y-4">
            <TaskReviewForm
              checklist={r.checklist}
              onAnswer={r.answer}
              verdict={r.verdict}
              onVerdict={r.setVerdict}
              note={r.note}
              onNote={r.setNote}
              saving={r.saving}
              saveError={r.saveError}
              disabledReason={disabledReason}
              onSave={(next) => void save(next)}
              hasNext={!!nextTaskId}
            />
            <section className="rounded-2xl border border-zinc-200 bg-white px-4 py-3">
              <h3 className="text-[12px] font-semibold text-black">Automatic checks</h3>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {v.checks.map((c) => (
                  <li
                    key={`${c.id}:${c.name}`}
                    title={`${c.name}${c.detail ? ` — ${c.detail}` : ''}`}
                    className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold ${
                      c.status === 'pass' ? 'bg-emerald-50 text-emerald-700' : c.status === 'fail' ? 'bg-rose-50 text-rose-700' : 'bg-zinc-100 text-zinc-500'
                    }`}
                  >
                    {c.id} {c.status}
                  </li>
                ))}
              </ul>
              {v.reviews.length > 0 && (
                <>
                  <h3 className="mt-4 text-[12px] font-semibold text-black">Review history</h3>
                  <ul className="mt-1.5 space-y-2">
                    {v.reviews.map((h, i) => (
                      <li key={i} className="text-[12px] text-zinc-600">
                        <span className={`mr-1.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold ${REVIEW_STATUS_TONE[h.verdict]}`}>{REVIEW_STATUS_LABELS[h.verdict]}</span>
                        {h.reviewer_name ?? 'Admin'} · {new Date(h.created_at).toLocaleString()}
                        {!h.current && ' · older package'}
                        {h.note && <p className="mt-0.5 whitespace-pre-wrap text-zinc-500">{h.note}</p>}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
