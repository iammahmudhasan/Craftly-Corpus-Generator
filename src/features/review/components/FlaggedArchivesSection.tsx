import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { ERROR_TAG_LABELS } from '../review.constants';
import { useArchiveFlags } from '../reviewAdmin.controller';

/** Archives whose reviewed cases suggest the whole archive needs a fix or removal. */
export const FlaggedArchivesSection: React.FC<{ refreshKey: number }> = ({ refreshKey }) => {
  const { flags, error } = useArchiveFlags(refreshKey);
  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white">
      <header className="border-b border-zinc-100 px-4 py-3.5">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-black">
          <AlertTriangle className="h-4 w-4 text-amber-600" /> Flagged archives
        </h3>
        <p className="text-[12px] text-zinc-500">Any rejected case, two or more needing fixes, or half the reviewed cases defective.</p>
      </header>
      {error && <p className="px-4 py-3 text-[13px] text-rose-700">{error}</p>}
      {flags.length === 0 ? (
        <p className="px-4 py-8 text-center text-[13px] text-zinc-500">No flagged archives.</p>
      ) : (
        <ul className="divide-y divide-zinc-100">
          {flags.map((f) => (
            <li key={f.upload_id} className="px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 truncate text-[13px] font-semibold text-black">
                  #{f.corpus_seq ?? '—'} · <span className="font-normal text-zinc-600">{f.author_name}</span>
                </p>
                <span className="shrink-0 text-[12px] font-semibold tabular-nums text-rose-700">{Math.round(f.defect_rate * 100)}% defective</span>
              </div>
              <p className="text-[12px] tabular-nums text-zinc-500">
                {f.reviewed_cases} reviewed · {f.rejected} rejected · {f.needs_fix} need fix · avg {f.avg_overall?.toFixed(2) ?? '—'}
              </p>
              {f.error_tags.length > 0 && (
                <p className="mt-1 flex flex-wrap gap-1">
                  {f.error_tags.map((t) => (
                    <span key={t} className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-medium text-rose-700">
                      {ERROR_TAG_LABELS[t] ?? t}
                    </span>
                  ))}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
