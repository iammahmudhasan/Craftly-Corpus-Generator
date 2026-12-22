import React, { useState } from 'react';
import { CheckCheck, ChevronDown, ClipboardCheck } from 'lucide-react';
import { ERROR_TAG_LABELS, VERDICT_LABELS } from '../review.constants';
import { focusAreas } from '../reviewCoaching.model';
import { useMyCaseFeedback } from '../reviewFeedback.controller';
import type { CaseFeedback } from '../reviewFeedback.types';

const VISIBLE = 8;

const FeedbackRow: React.FC<{ f: CaseFeedback }> = ({ f }) => {
  const [open, setOpen] = useState(false);
  const verdict = f.final_verdict ? VERDICT_LABELS[f.final_verdict] : null;
  const hasDetail = f.notes.length > 0 || f.highlights.length > 0;
  return (
    <li className="px-4 py-3">
      <button
        type="button"
        onClick={() => hasDetail && setOpen((o) => !o)}
        aria-expanded={hasDetail ? open : undefined}
        className={`flex w-full items-center gap-3 text-left ${hasDetail ? 'cursor-pointer' : 'cursor-default'}`}
      >
        {!f.acknowledged_at && f.status !== 'disputed' && <span className="h-2 w-2 shrink-0 rounded-full bg-sky-500" aria-label="New" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold text-black">
            #{f.corpus_seq ?? '—'} · <span className="font-mono text-[12px] font-normal">{f.case_id}</span>
          </span>
          <span className="block truncate text-[11.5px] text-zinc-500">
            {f.task ?? '—'} · {new Date(f.updated_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
          </span>
        </span>
        {verdict ? (
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${verdict.className}`}>
            {verdict.label}
            {f.final_overall != null && ` · ${f.final_overall.toFixed(1)}`}
          </span>
        ) : (
          <span className="shrink-0 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700">Under review</span>
        )}
        {hasDetail && <ChevronDown className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`} />}
      </button>
      {f.error_tags.length > 0 && (
        <p className="mt-1.5 flex flex-wrap gap-1">
          {f.error_tags.map((t) => (
            <span key={t} className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-medium text-rose-700">
              {ERROR_TAG_LABELS[t] ?? t}
            </span>
          ))}
        </p>
      )}
      {open && (
        <div className="mt-2 space-y-2 rounded-xl bg-zinc-50 p-3">
          {f.notes.map((n, i) => (
            <p key={i} className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-zinc-800">
              {n}
            </p>
          ))}
          {f.highlights.map((h, i) => (
            <p key={`h${i}`} className="text-[12px] text-zinc-700">
              <span className="text-zinc-500">{h.message_index < 0 ? 'Answer' : `Turn ${h.message_index + 1}`}: </span>
              <mark className="rounded-sm bg-amber-200/70 px-0.5">“{h.quote}”</mark>
              {h.note && <span> — {h.note}</span>}
            </p>
          ))}
        </div>
      )}
    </li>
  );
};

/** Contributor view of human review results on their own cases. Hidden until something is reviewed. */
export const MyReviewFeedbackCard: React.FC = () => {
  const { items, summary, error, acknowledgeAll } = useMyCaseFeedback();
  const [showAll, setShowAll] = useState(false);
  if (items.length === 0 && !error) return null;
  const visible = showAll ? items : items.slice(0, VISIBLE);

  return (
    <section aria-label="Review results" className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 px-4 py-3.5">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-100">
            <ClipboardCheck className="h-4.5 w-4.5 text-black" />
          </span>
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-[14px] font-semibold text-black">
              Review results
              {summary.unread > 0 && (
                <span className="rounded-full bg-sky-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">{summary.unread} new</span>
              )}
            </h3>
            <p className="text-[12px] text-zinc-500">Reviewers check a sample of your cases. Fix the patterns below in your next archives.</p>
          </div>
        </div>
        {summary.unread > 0 && (
          <button
            type="button"
            onClick={() => void acknowledgeAll()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-semibold text-zinc-700 hover:border-black cursor-pointer"
          >
            <CheckCheck className="h-3.5 w-3.5" /> Mark all read
          </button>
        )}
      </header>

      {error && <p className="px-4 py-3 text-[13px] text-rose-700">{error}</p>}

      <div className="grid grid-cols-2 gap-px bg-zinc-100 sm:grid-cols-5">
        {[
          { label: 'Avg score', value: summary.avgOverall?.toFixed(2) ?? '—' },
          { label: 'Approved', value: summary.approved, tone: 'text-emerald-700' },
          { label: 'Needs fix', value: summary.needsFix, tone: 'text-amber-700' },
          { label: 'Rejected', value: summary.rejected, tone: 'text-rose-700' },
          { label: 'Under review', value: summary.underReview, tone: 'text-violet-700' },
        ].map((t) => (
          <div key={t.label} className="bg-white px-4 py-3">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-zinc-400">{t.label}</p>
            <p className={`mt-0.5 text-lg font-bold tabular-nums ${t.tone ?? 'text-black'}`}>{t.value}</p>
          </div>
        ))}
      </div>

      {summary.topTags.length > 0 && (
        <div className="border-t border-zinc-100 px-4 py-3">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-zinc-400">Focus areas</p>
          <ul className="mt-1.5 space-y-1.5">
            {focusAreas(summary.topTags).map((a) => (
              <li key={a.tag} className="text-[12px] leading-snug text-zinc-600">
                <span className="font-semibold text-rose-700">
                  {ERROR_TAG_LABELS[a.tag] ?? a.tag} × {a.count}
                </span>{' '}
                — {a.fix}
              </li>
            ))}
          </ul>
        </div>
      )}

      <ul className="divide-y divide-zinc-100 border-t border-zinc-100">
        {visible.map((f) => (
          <FeedbackRow key={`${f.upload_id}:${f.case_id}`} f={f} />
        ))}
      </ul>
      {items.length > VISIBLE && (
        <button
          type="button"
          onClick={() => setShowAll((s) => !s)}
          className="w-full border-t border-zinc-100 py-2.5 text-[12.5px] font-semibold text-black hover:bg-zinc-50 cursor-pointer"
        >
          {showAll ? 'Show fewer' : `Show all ${items.length}`}
        </button>
      )}
    </section>
  );
};
