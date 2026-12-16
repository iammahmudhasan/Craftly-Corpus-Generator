import React from 'react';
import { CheckCircle2, Loader2, RefreshCw, SkipForward } from 'lucide-react';
import { TIER_LABELS } from '../review.constants';
import { useReviewQueue } from '../review.controller';
import { ReviewCaseViewer } from './ReviewCaseViewer';
import { ReviewRubricForm } from './ReviewRubricForm';

const cardClass = 'rounded-2xl border border-zinc-200/90 bg-white p-4 sm:p-5';

/** Review queue: one sampled case at a time, rubric on the side (below on phones). */
export const ReviewQueuePanel: React.FC<{ onReviewSaved: () => void }> = ({ onReviewSaved }) => {
  const q = useReviewQueue();

  if (q.loading && !q.currentCase) {
    return (
      <div className={`${cardClass} flex items-center justify-center gap-2 py-16 text-[13px] text-zinc-500`}>
        <Loader2 className="h-4 w-4 animate-spin" /> Picking an archive to review…
      </div>
    );
  }

  if (q.queueEmpty) {
    return (
      <div className={`${cardClass} py-14 text-center`}>
        <CheckCircle2 className="mx-auto mb-3 h-8 w-8 text-emerald-600" />
        <p className="text-[15px] font-semibold text-black">Nothing left to review</p>
        <p className="mt-1 text-[13px] text-zinc-500">Every contributor is at their sample rate. Check back after new uploads.</p>
        <button
          type="button"
          onClick={() => void q.loadNext()}
          className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-200 px-3.5 text-[13px] font-semibold cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Check again
        </button>
      </div>
    );
  }

  const { archive, currentCase } = q;
  const tier = archive ? TIER_LABELS[archive.tier] : null;

  return (
    <div className="space-y-4">
      {archive && (
        <div className={`${cardClass} flex flex-wrap items-center gap-x-4 gap-y-2`}>
          <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
            <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-black">
              Archive #{archive.corpus_seq ?? '—'}
              {tier && <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${tier.className}`}>{tier.label}</span>}
            </p>
            <p className="text-[12px] text-zinc-500 sm:truncate">
              {archive.author_name} · {new Date(archive.uploaded_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
              {' · '}sampled at {Math.round(archive.sample_rate * 100)}%
            </p>
          </div>
          <span className="rounded-full bg-zinc-100 px-3 py-1 text-[12px] font-semibold tabular-nums text-black">
            Case {Math.min(q.caseIndex + 1, q.caseTotal)} of {q.caseTotal}
          </span>
          <button
            type="button"
            onClick={q.skipArchive}
            disabled={q.loading || q.saving}
            className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 sm:ml-0 text-[12.5px] font-semibold text-zinc-700 hover:border-zinc-400 disabled:opacity-50 cursor-pointer"
          >
            <SkipForward className="h-3.5 w-3.5" /> Skip archive
          </button>
        </div>
      )}

      {q.error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">
          {q.error}
        </p>
      )}

      {currentCase && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
          <div className={cardClass}>
            <ReviewCaseViewer reviewCase={currentCase} />
          </div>
          <div className={`${cardClass} lg:sticky lg:top-6`}>
            <ReviewRubricForm
              key={`${archive?.upload_id}-${currentCase.caseId}`}
              saving={q.saving}
              onSubmit={async (scores, verdict, notes) => {
                const ok = await q.submit(scores, verdict, notes);
                if (ok) onReviewSaved();
                return ok;
              }}
            />
          </div>
        </div>
      )}

      {q.reviewedThisSession > 0 && (
        <p className="text-center text-[12px] text-zinc-500">
          {q.reviewedThisSession} case{q.reviewedThisSession === 1 ? '' : 's'} reviewed this session
        </p>
      )}
    </div>
  );
};
