import React, { useRef, useState } from 'react';
import { Check, Clock, Loader2 } from 'lucide-react';
import { FAST_REVIEW_SECONDS, REVIEW_NOTES_MAX, REVIEW_VERDICTS } from '../review.constants';
import { overallScore, reviewFormError } from '../review.model';
import { REVIEW_CRITERIA } from '../review.rubric';
import { moveCriterion, nextUnscored } from '../reviewShortcuts.model';
import { useReviewShortcuts } from '../reviewShortcuts.controller';
import type { ReviewErrorTag, ReviewHighlight, ReviewScores, ReviewSubmission, ReviewVerdict } from '../review.types';
import { ErrorTagPicker } from './ErrorTagPicker';
import { HighlightList } from './HighlightList';
import { ReviewScoreField } from './ReviewScoreField';
import { ReviewShortcutHelp } from './ReviewShortcutHelp';

interface ReviewRubricFormProps {
  saving: boolean;
  /** Why this case cannot be approved (a broken quote or a batch-gate flag), or null. */
  approvalBlock?: string | null;
  seconds: number;
  highlights: ReviewHighlight[];
  onHighlightsChange: (list: ReviewHighlight[]) => void;
  onSubmit: (review: ReviewSubmission) => Promise<boolean>;
  /** Opens the skip-archive choices (shortcut S). */
  onSkipRequest: () => void;
}

const VERDICT_ACTIVE: Record<ReviewVerdict, string> = {
  approved: 'border-emerald-600 bg-emerald-600 text-white',
  needs_fix: 'border-amber-500 bg-amber-500 text-white',
  rejected: 'border-rose-600 bg-rose-600 text-white',
};

const formatClock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Anchored rubric (1–5 per criterion), verdict, defect tags, flagged passages and notes for one case. */
export const ReviewRubricForm: React.FC<ReviewRubricFormProps> = ({ saving, approvalBlock = null, seconds, highlights, onHighlightsChange, onSubmit, onSkipRequest }) => {
  const [scores, setScores] = useState<Partial<ReviewScores>>({});
  const [verdict, setVerdict] = useState<ReviewVerdict | null>(null);
  const [errorTags, setErrorTags] = useState<ReviewErrorTag[]>([]);
  const [notes, setNotes] = useState('');
  const [touched, setTouched] = useState(false);
  const [active, setActive] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  const score = (index: number, n: number) => {
    const next = { ...scores, [REVIEW_CRITERIA[index].id]: n };
    setScores(next);
    setActive(nextUnscored(index, REVIEW_CRITERIA.map((c) => next[c.id] !== undefined)));
  };

  useReviewShortcuts(!saving, (s) => {
    if (s.kind === 'score') score(active, s.score);
    else if (s.kind === 'move') setActive((i) => moveCriterion(i, s.step, REVIEW_CRITERIA.length));
    else if (s.kind === 'verdict') {
      if (s.verdict === 'approved' && approvalBlock) return;
      setVerdict(s.verdict);
      // Needs fix and Reject need a note: put the cursor there.
      if (s.verdict !== 'approved') window.setTimeout(() => notesRef.current?.focus(), 0);
    } else if (s.kind === 'notes') notesRef.current?.focus();
    else if (s.kind === 'blur') (document.activeElement as HTMLElement | null)?.blur();
    else if (s.kind === 'submit') formRef.current?.requestSubmit();
    else if (s.kind === 'skip') onSkipRequest();
    else if (s.kind === 'help') setHelpOpen((o) => !o);
  });

  const overall = overallScore(scores);
  const formError = verdict === 'approved' && approvalBlock ? approvalBlock : reviewFormError(scores, verdict, notes, errorTags);
  const needsDetail = verdict !== null && verdict !== 'approved';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (formError || !verdict) return;
    await onSubmit({ scores: scores as ReviewScores, verdict, notes, errorTags, highlights });
  };

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="space-y-5">
      <p className="text-[11.5px] text-zinc-500">Read the whole case before scoring.</p>
      <div className="flex items-start justify-between text-[11.5px] text-zinc-500">
        <ReviewShortcutHelp open={helpOpen} onToggle={() => setHelpOpen((o) => !o)} />
        <span className="inline-flex items-center gap-1 tabular-nums" title="Time on this case (only while the tab is open)">
          <Clock className="h-3.5 w-3.5" /> {formatClock(seconds)}
        </span>
      </div>

      <div className="space-y-3.5">
        {REVIEW_CRITERIA.map((c, i) => (
          <ReviewScoreField
            key={c.id}
            criterion={c}
            value={scores[c.id]}
            active={i === active}
            onChange={(n) => score(i, n)}
          />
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
              disabled={v.id === 'approved' && Boolean(approvalBlock)}
              onClick={() => setVerdict(v.id)}
              className={`h-10 rounded-lg border text-[12.5px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                verdict === v.id ? VERDICT_ACTIVE[v.id] : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
        {approvalBlock && <p className="mt-1.5 text-[12px] text-red-700">{approvalBlock}</p>}
      </fieldset>

      <ErrorTagPicker value={errorTags} required={needsDetail} onChange={setErrorTags} />

      <div>
        <p className="mb-1.5 text-[13px] font-semibold text-black">Flagged passages</p>
        <HighlightList value={highlights} onChange={onHighlightsChange} />
      </div>

      <label className="block">
        <span className="mb-1.5 flex items-baseline justify-between text-[13px] font-semibold text-black">
          Notes for the contributor
          <span className="text-[11px] font-normal text-zinc-400">{needsDetail ? 'Required' : 'Optional'}</span>
        </span>
        <textarea
          ref={notesRef}
          value={notes}
          onChange={(e) => setNotes(e.target.value.slice(0, REVIEW_NOTES_MAX))}
          rows={4}
          placeholder="What is wrong, and how should it be fixed?"
          className="w-full resize-y rounded-xl border border-zinc-200 px-3 py-2.5 text-[13px] text-black placeholder:text-zinc-400 focus:border-black focus:outline-none"
        />
      </label>

      {touched && formError && <p className="text-[12px] font-medium text-rose-600">{formError}</p>}
      {!formError && seconds < FAST_REVIEW_SECONDS && (
        <p className="text-[11.5px] text-amber-700">Under {FAST_REVIEW_SECONDS} seconds — make sure you read the whole case.</p>
      )}

      <button
        type="submit"
        disabled={saving}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-black text-[14px] font-semibold text-white transition-opacity disabled:opacity-60 cursor-pointer"
      >
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
        Save review & next
        <kbd className="ml-1 rounded border border-white/30 px-1 text-[10px] font-medium text-white/70">Ctrl ↵</kbd>
      </button>
    </form>
  );
};
