import React, { useState } from 'react';
import { Download, Loader2, Lock } from 'lucide-react';
import type { TrainingExport, TrainingPolicy } from '../training.types';

/** Freeze the current policy into an export, and download past exports' manifests. */
export const TrainingExportsList: React.FC<{
  policy: TrainingPolicy;
  disabled: boolean;
  exports: TrainingExport[];
  creating: boolean;
  downloadingId: string | null;
  onCreate: (name: string, policy: TrainingPolicy) => Promise<boolean>;
  onDownload: (exp: TrainingExport) => void;
}> = ({ policy, disabled, exports, creating, downloadingId, onCreate, onDownload }) => {
  const [name, setName] = useState('');
  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white">
      <header className="border-b border-zinc-100 px-4 py-3.5">
        <h3 className="text-[14px] font-semibold text-black">Frozen exports</h3>
        <p className="text-[12px] text-zinc-500">
          An export saves today's decision for every archive, so a training run can be repeated exactly. Later reviews do not change it.
        </p>
      </header>
      <form
        className="flex flex-wrap gap-2 border-b border-zinc-100 px-4 py-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await onCreate(name, policy)) setName('');
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value.slice(0, 120))}
          placeholder="Export name, e.g. SFT run 3"
          className="h-10 min-w-0 flex-1 rounded-xl border border-zinc-200 px-3 text-[13px] focus:border-black focus:outline-none"
        />
        <button
          type="submit"
          disabled={disabled || creating || !name.trim()}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-black px-4 text-[13px] font-semibold text-white disabled:opacity-50 cursor-pointer"
        >
          {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
          Freeze export
        </button>
      </form>
      {exports.length === 0 ? (
        <p className="px-4 py-8 text-center text-[13px] text-zinc-500">No exports yet.</p>
      ) : (
        <ul className="divide-y divide-zinc-100">
          {exports.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-black">{x.name}</p>
                <p className="text-[11.5px] tabular-nums text-zinc-500">
                  {new Date(x.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  {' · '}
                  {x.archive_count.toLocaleString()} archives · ~{x.summary.cases_estimated.toLocaleString()} cases · min {Number(x.policy.min_overall).toFixed(1)}
                </p>
                <p className="truncate font-mono text-[10.5px] text-zinc-400">{x.id}</p>
              </div>
              <button
                type="button"
                onClick={() => onDownload(x)}
                disabled={downloadingId === x.id}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-semibold text-zinc-700 hover:border-black disabled:opacity-60 cursor-pointer"
              >
                {downloadingId === x.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                Manifest
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
