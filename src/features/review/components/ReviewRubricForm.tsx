import React, { useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { REVIEW_CRITERIA, REVIEW_NOTES_MAX, REVIEW_VERDICTS } from '../review.constants';
import { overallScore, reviewFormError } from '../review.model';
import type { ReviewScores, ReviewVerdict } from '../review.types';

interface ReviewRubricFormProps {
  saving: boolean;
  onSubmit: (scores: ReviewScores, verdict: ReviewVerdict, notes: string) => Promise<boolean>;
}

const VERDICT_ACTIVE: Record<ReviewVerdict, string> = {
  approved: 'border-emerald-600 bg-emerald-600 text-white',
  needs_fix: 'border-amber-500 bg-amber-500 text-white',
  rejected: 'border-rose-600 bg-rose-600 text-white',
};

/** Rubric scoring (1–5 per criterion), verdict and reviewer notes for one case. */
export const ReviewRubricForm: React.FC<ReviewRubricFormProps> = ({ saving, onSubmit }) => {
  const [scores, setScores] = useState<Partial<ReviewScores>>({});
  const [verdict, setVerdict] = useState<ReviewVerdict | null>(null);
  const [notes, setNotes] = useState('');
  const [touched, setTouched] = useState(false);

  const overall = overallScore(scores);
  const formError = reviewFormError(scores, verdict, notes);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (formError || !verdict) return;
    await onSubmit(scores as ReviewScores, verdict, notes);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="space-y-3.5">
        {REVIEW_CRITERIA.map((c) => (
          <fieldset key={c.id}>
            <legend className="flex w-full items-baseline justify-between gap-2">
              <span className="text-[13px] font-semibold text-black">{c.label}</span>
              <span className="text-[11px] tabular-nums text-zinc-400">{scores[c.id] ?? '–'}/5</span>
            </legend>
            <p className="mb-1.5 text-[11px] leading-snug text-zinc-500">{c.hint}</p>
            <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label={c.label}>
              {[1, 2, 3, 4, 5].map((n) => {
                const active = scores[c.id] === n;
                return (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setScores((s) => ({ ...s, [c.id]: n }))}
                    className={`h-9 rounded-lg border text-[13px] font-semibold tabular-nums transition-colors cursor-pointer ${
                      active ? 'border-black bg-black text-white' : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-400'
                    }`}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>

      <div className="flex items-center justify-between rounded-xl bg-zinc-50 px-3.5 py-2.5">
        <span className="text-[12px] font-medium text-zinc-500">Overall</span>
        <span className="text-lg font-bold tabular-nums text-black">{overall?.toFixed(2) ?? '—'}</span>
      </div>

      <fieldset>
        <legend className="mb-1.5 text-[13px] font-semibold text-black">Verdict</legend>
        <div className="grid grid-cols-3 gap-1.5">
          {REVIEW_VERDICTS.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={verdict === v.id}
              onClick={() => setVerdict(v.id)}
              className={`h-10 rounded-lg border text-[12.5px] font-semibold transition-colors cursor-pointer ${
                verdict === v.id ? VERDICT_ACTIVE[v.id] : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="block">
        <span className="mb-1.5 flex items-baseline justify-between text-[13px] font-semibold text-black">
          Notes
          <span className="text-[11px] font-normal text-zinc-400">
            {verdict && verdict !== 'approved' ? 'Required' : 'Optional'}
          </span>
        </span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value.slice(0, REVIEW_NOTES_MAX))}
          rows={4}
          placeholder="What is wrong, and how should it be fixed?"
          className="w-full resize-y rounded-xl border border-zinc-200 px-3 py-2.5 text-[13px] text-black placeholder:text-zinc-400 focus:border-black focus:outline-none"
        />
      </label>

      {touched && formError && <p className="text-[12px] font-medium text-rose-600">{formError}</p>}

      <button
        type="submit"
        disabled={saving}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-black text-[14px] font-semibold text-white transition-opacity disabled:opacity-60 cursor-pointer"
      >
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
        Save review & next
      </button>
    </form>
  );
};
