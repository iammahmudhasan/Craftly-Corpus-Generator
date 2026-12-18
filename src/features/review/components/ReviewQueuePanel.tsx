import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, RefreshCw, SkipForward } from 'lucide-react';
import { CLAIM_MINUTES } from '../review.constants';
import { useReviewQueue } from '../review.controller';
import { ReviewWorkspace } from './ReviewWorkspace';

const cardClass = 'rounded-2xl border border-zinc-200/90 bg-white p-4 sm:p-5';

const SKIP_REASONS: readonly { id: string; label: string }[] = [
  { id: 'unreadable', label: 'Archive is broken' },
  { id: 'language', label: "Can't judge this language" },
  { id: 'conflict', label: 'Conflict of interest' },
  { id: 'other', label: 'Other' },
];

/**
 * Blind review queue: the author, their tier and their own verdict are never shown. Cases are claimed for 45 minutes and
 * resumed if the page is closed; some tasks are second opinions or known-answer checks.
 */
export const ReviewQueuePanel: React.FC<{ onReviewSaved: () => void }> = ({ onReviewSaved }) => {
  const q = useReviewQueue();
  const [skipOpen, setSkipOpen] = useState(false);
  const skipRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (skipOpen) skipRef.current?.scrollIntoView({ block: 'nearest' });
  }, [skipOpen]);

  if (q.loading && !q.currentItem) {
    return (
      <div className={`${cardClass} flex items-center justify-center gap-2 py-16 text-[13px] text-zinc-500`}>
        <Loader2 className="h-4 w-4 animate-spin" /> Finding the next case…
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

  const { task, currentItem } = q;
  const kindLabel = task?.kind === 'resume' ? 'Resumed' : task?.kind === 'assigned' ? 'Assigned case' : null;

  return (
    <div className="space-y-4">
      {task && (
        <div className={`${cardClass} space-y-3`}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
              <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-black">
                Archive #{task.corpus_seq ?? '—'}
                {kindLabel && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10.5px] font-semibold text-violet-700">{kindLabel}</span>}
              </p>
              <p className="text-[12px] text-zinc-500 sm:truncate">
                Uploaded {new Date(task.uploaded_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                {' · '}author hidden · held for you {CLAIM_MINUTES} min
              </p>
            </div>
            <span className="rounded-full bg-zinc-100 px-3 py-1 text-[12px] font-semibold tabular-nums text-black">
              Case {Math.min(q.caseIndex + 1, q.caseTotal)} of {q.caseTotal}
            </span>
            <button
              type="button"
              onClick={() => setSkipOpen((o) => !o)}
              aria-expanded={skipOpen}
              disabled={q.loading || q.saving}
              className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 sm:ml-0 text-[12.5px] font-semibold text-zinc-700 hover:border-zinc-400 disabled:opacity-50 cursor-pointer"
            >
              <SkipForward className="h-3.5 w-3.5" /> Skip archive
            </button>
          </div>
          {skipOpen && (
            <div ref={skipRef} className="flex flex-wrap items-center gap-1.5 border-t border-zinc-100 pt-3">
              <span className="mr-1 text-[12px] text-zinc-500">Why?</span>
              {SKIP_REASONS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setSkipOpen(false);
                    void q.skipArchive(r.id);
                  }}
                  className="h-8 rounded-full border border-zinc-200 px-3 text-[12px] font-medium text-zinc-700 hover:border-black cursor-pointer"
                >
                  {r.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {q.error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">
          {q.error}
        </p>
      )}

      {currentItem && (
        <ReviewWorkspace
          key={currentItem.assignmentId}
          item={currentItem}
          saving={q.saving}
          onSubmit={async (review, seconds) => {
            const ok = await q.submit(review, seconds);
            if (ok) onReviewSaved();
            return ok;
          }}
          onSkipRequest={() => setSkipOpen(true)}
        />
      )}

      {q.reviewedThisSession > 0 && (
        <p className="text-center text-[12px] text-zinc-500">
          {q.reviewedThisSession} case{q.reviewedThisSession === 1 ? '' : 's'} reviewed this session
        </p>
      )}
    </div>
  );
};
