import React, { useRef, useState } from 'react';
import { Code2, FileText, Loader2, RefreshCw, Upload } from 'lucide-react';
import { useMyCodingTasks } from '../tasks.controller';
import { TASK_DAILY_LIMIT, TASK_GENERATOR_PROMPT_PATH } from '../tasks.constants';
import { CodingTaskRow } from './CodingTaskRow';

const VISIBLE = 8;

export const MyCodingTasksCard: React.FC = () => {
  const { userId, data, loading, error, uploading, notes, refresh, uploadFiles, clearNotes } = useMyCodingTasks();
  const inputRef = useRef<HTMLInputElement>(null);
  const [showAll, setShowAll] = useState(false);
  if (!userId) return null;

  const tasks = data?.tasks ?? [];
  const by = data?.by_status ?? {};
  const visible = showAll ? tasks : tasks.slice(0, VISIBLE);

  return (
    <section aria-label="My coding tasks" className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 px-4 py-3.5">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-100">
            <Code2 className="h-4.5 w-4.5 text-black" />
          </span>
          <div className="min-w-0">
            <h3 className="text-[14px] font-semibold text-black">My coding tasks</h3>
            <p className="text-[12px] text-zinc-500">
              Upload craftly-task/1 packages (ZIP, up to {TASK_DAILY_LIMIT} a day). Each one is run in a sandbox and you get the result here.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={TASK_GENERATOR_PROMPT_PATH}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-semibold text-zinc-700 hover:border-black"
          >
            <FileText className="h-3.5 w-3.5" /> Task prompt
          </a>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-semibold text-zinc-700 hover:border-black disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-black px-3 text-[12px] font-semibold text-white hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
          >
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {uploading ? 'Uploading…' : 'Upload task ZIP'}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) void uploadFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      </header>

      {error && <p className="px-4 py-3 text-[13px] text-rose-700">{error}</p>}

      {notes.length > 0 && (
        <div className="border-b border-zinc-100 px-4 py-2.5">
          <ul className="space-y-1">
            {notes.map((n, i) => (
              <li key={i} className={`text-[12px] ${n.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
                {n.text}
              </li>
            ))}
          </ul>
          <button type="button" onClick={clearNotes} className="mt-1 text-[11px] font-semibold text-zinc-500 hover:text-black cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-px bg-zinc-100 sm:grid-cols-5">
        {[
          { label: 'Passed checks', value: by.accepted ?? 0, tone: 'text-sky-700' },
          { label: 'Approved', value: data?.by_review?.approved ?? 0, tone: 'text-emerald-700' },
          { label: 'Failed checks', value: by.rejected ?? 0, tone: 'text-rose-700' },
          { label: 'Checking', value: by.validating ?? 0, tone: 'text-violet-700' },
          { label: 'Waiting', value: by.pending ?? 0 },
        ].map((t) => (
          <div key={t.label} className="bg-white px-4 py-3">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-zinc-400">{t.label}</p>
            <p className={`mt-0.5 text-lg font-bold tabular-nums ${t.tone ?? 'text-black'}`}>{t.value}</p>
          </div>
        ))}
      </div>

      {tasks.length === 0 ? (
        <p className="border-t border-zinc-100 px-4 py-4 text-[12.5px] text-zinc-500">
          {loading ? 'Loading…' : 'No coding tasks yet. Generate one with the task prompt, check it locally, then upload the ZIP.'}
        </p>
      ) : (
        <ul className="divide-y divide-zinc-100 border-t border-zinc-100">
          {visible.map((t) => (
            <CodingTaskRow key={t.task_id} task={t} />
          ))}
        </ul>
      )}
      {tasks.length > VISIBLE && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="w-full border-t border-zinc-100 px-4 py-2.5 text-[12px] font-semibold text-zinc-600 hover:text-black cursor-pointer"
        >
          {showAll ? 'Show fewer' : `Show all ${tasks.length}`}
        </button>
      )}
    </section>
  );
};
