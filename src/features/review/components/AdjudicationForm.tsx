import React, { useState } from 'react';
import { Gavel, Loader2 } from 'lucide-react';
import { REVIEW_NOTES_MAX, REVIEW_VERDICTS } from '../review.constants';
import type { ReviewVerdict } from '../review.types';
import type { DisputedCase } from '../reviewAdmin.types';

interface AdjudicationFormProps {
  dispute: DisputedCase;
  saving: boolean;
  onSubmit: (input: { uploadId: string; caseId: string; verdict: ReviewVerdict; overall: number; notes: string }) => Promise<boolean>;
}

/** Final decision on a disputed case: verdict, overall score and a written reason. */
export const AdjudicationForm: React.FC<AdjudicationFormProps> = ({ dispute, saving, onSubmit }) => {
  const avg = dispute.reviews.reduce((a, r) => a + r.overall, 0) / Math.max(dispute.reviews.length, 1);
  const [verdict, setVerdict] = useState<ReviewVerdict | null>(null);
  const [overall, setOverall] = useState(String(Math.round(avg * 10) / 10));
  const [notes, setNotes] = useState('');
  const [touched, setTouched] = useState(false);

  const value = Number(overall);
  const error = !verdict
    ? 'Choose the final verdict.'
    : !(value >= 1 && value <= 5)
      ? 'Overall must be between 1 and 5.'
      : !notes.trim()
        ? 'Explain the decision.'
        : null;

  return (
    <form
      className="space-y-3 border-t border-zinc-100 pt-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setTouched(true);
        if (error || !verdict) return;
        await onSubmit({ uploadId: dispute.upload_id, caseId: dispute.case_id, verdict, overall: value, notes });
      }}
    >
      <p className="text-[13px] font-semibold text-black">Final decision</p>
      <div className="grid grid-cols-3 gap-1.5">
        {REVIEW_VERDICTS.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={verdict === v.id}
            onClick={() => setVerdict(v.id)}
            className={`h-9 rounded-lg border text-[12px] font-semibold cursor-pointer ${
              verdict === v.id ? 'border-black bg-black text-white' : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
            }`}
          >
            {v.label}
          </button>
        ))}
      </div>
      <label className="flex items-center justify-between gap-3 text-[12.5px] text-zinc-600">
        Overall (1–5)
        <input
          type="number"
          min={1}
          max={5}
          step={0.1}
          value={overall}
          onChange={(e) => setOverall(e.target.value)}
          className="h-9 w-24 rounded-lg border border-zinc-200 px-2.5 text-right tabular-nums focus:border-black focus:outline-none"
        />
      </label>
      <textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value.slice(0, REVIEW_NOTES_MAX))}
        rows={3}
        placeholder="Why this decision? The contributor sees this."
        className="w-full resize-y rounded-xl border border-zinc-200 px-3 py-2.5 text-[13px] focus:border-black focus:outline-none"
      />
      {touched && error && <p className="text-[12px] font-medium text-rose-600">{error}</p>}
      <button
        type="submit"
        disabled={saving}
        className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-black text-[13px] font-semibold text-white disabled:opacity-60 cursor-pointer"
      >
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Gavel className="h-4 w-4" />}
        Save decision
      </button>
    </form>
  );
};
