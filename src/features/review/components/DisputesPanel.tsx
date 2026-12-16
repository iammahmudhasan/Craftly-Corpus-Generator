import React, { useState } from 'react';
import { Loader2, Scale } from 'lucide-react';
import { ERROR_TAG_LABELS, VERDICT_LABELS } from '../review.constants';
import { useArchiveCase, useDisputes } from '../reviewAdmin.controller';
import type { DisputedCase } from '../reviewAdmin.types';
import { AdjudicationForm } from './AdjudicationForm';
import { ReviewCaseViewer } from './ReviewCaseViewer';

const cardClass = 'rounded-2xl border border-zinc-200/90 bg-white p-4 sm:p-5';

const DisputeDetail: React.FC<{ dispute: DisputedCase; saving: boolean; onResolve: Parameters<typeof AdjudicationForm>[0]['onSubmit'] }> = ({
  dispute,
  saving,
  onResolve,
}) => {
  const { reviewCase, loading, error } = useArchiveCase(dispute.storage_path, dispute.case_id);
  const highlights = dispute.reviews.flatMap((r) => r.highlights ?? []);
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
      <div className={cardClass}>
        {loading && (
          <p className="flex items-center gap-2 text-[13px] text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Opening the case…
          </p>
        )}
        {error && <p className="text-[13px] text-rose-700">{error}</p>}
        {reviewCase && <ReviewCaseViewer reviewCase={reviewCase} highlights={highlights} />}
      </div>
      <div className={`${cardClass} space-y-4 lg:sticky lg:top-6`}>
        {dispute.reviews.map((r) => (
          <div key={r.label} className="rounded-xl border border-zinc-200 p-3">
            <div className="flex items-center justify-between">
              <p className="text-[12.5px] font-semibold text-black">{r.label}</p>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${VERDICT_LABELS[r.verdict].className}`}>
                {VERDICT_LABELS[r.verdict].label} · {r.overall.toFixed(2)}
              </span>
            </div>
            <p className="mt-1 text-[11px] tabular-nums text-zinc-500">
              {Object.entries(r.scores)
                .map(([k, v]) => `${k} ${v}`)
                .join(' · ')}
            </p>
            {r.error_tags.length > 0 && (
              <p className="mt-1.5 flex flex-wrap gap-1">
                {r.error_tags.map((t) => (
                  <span key={t} className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-medium text-rose-700">
                    {ERROR_TAG_LABELS[t] ?? t}
                  </span>
                ))}
              </p>
            )}
            {r.notes && <p className="mt-1.5 whitespace-pre-wrap text-[12px] text-zinc-700">{r.notes}</p>}
          </div>
        ))}
        <AdjudicationForm key={`${dispute.upload_id}-${dispute.case_id}`} dispute={dispute} saving={saving} onSubmit={onResolve} />
      </div>
    </div>
  );
};

/** Cases where two independent reviewers disagreed; an admin decides the final verdict. */
export const DisputesPanel: React.FC<{ refreshKey: number; onResolved: () => void }> = ({ refreshKey, onResolved }) => {
  const d = useDisputes(refreshKey, onResolved);
  const [selected, setSelected] = useState<string | null>(null);
  const keyOf = (x: DisputedCase) => `${x.upload_id}:${x.case_id}`;
  const current = d.disputes.find((x) => keyOf(x) === selected) ?? d.disputes[0] ?? null;

  if (d.loading && d.disputes.length === 0) {
    return (
      <div className={`${cardClass} flex items-center justify-center gap-2 py-12 text-[13px] text-zinc-500`}>
        <Loader2 className="h-4 w-4 animate-spin" /> Loading disputes…
      </div>
    );
  }
  if (d.disputes.length === 0) {
    return (
      <div className={`${cardClass} py-12 text-center`}>
        <Scale className="mx-auto mb-3 h-8 w-8 text-zinc-400" />
        <p className="text-[15px] font-semibold text-black">No disputes</p>
        <p className="mt-1 text-[13px] text-zinc-500">When two reviewers disagree on a case, it appears here.</p>
        {d.error && <p className="mt-2 text-[13px] text-rose-700">{d.error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {d.disputes.map((x) => (
          <button
            key={keyOf(x)}
            type="button"
            onClick={() => setSelected(keyOf(x))}
            className={`h-8 shrink-0 rounded-full border px-3 text-[12px] font-semibold cursor-pointer ${
              current && keyOf(current) === keyOf(x) ? 'border-black bg-black text-white' : 'border-zinc-200 bg-white text-zinc-700'
            }`}
          >
            #{x.corpus_seq ?? '—'} · {x.case_id}
          </button>
        ))}
      </div>
      {d.error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">{d.error}</p>}
      {current && <DisputeDetail dispute={current} saving={d.saving} onResolve={d.resolve} />}
    </div>
  );
};
