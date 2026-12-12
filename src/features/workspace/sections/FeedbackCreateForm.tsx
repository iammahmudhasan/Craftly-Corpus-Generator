import React from 'react';
import { Send } from 'lucide-react';
import {
  FEEDBACK_PRIORITY_OPTIONS,
  type FeedbackKind,
  type FeedbackPriority,
} from '../../../lib/workspaceFeedback';

interface FeedbackCreateFormProps {
  activeKind: FeedbackKind;
  heading: string;
  submitLabel: string;
  draftTitle: string;
  setDraftTitle: (val: string) => void;
  draftDescription: string;
  setDraftDescription: (val: string) => void;
  draftPriority: FeedbackPriority;
  setDraftPriority: (val: FeedbackPriority) => void;
  submitting: boolean;
  feedbackError: string | null;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}

/** Form for submitting a new bug report or feature request. */
export const FeedbackCreateForm: React.FC<FeedbackCreateFormProps> = ({
  activeKind,
  heading,
  submitLabel,
  draftTitle,
  setDraftTitle,
  draftDescription,
  setDraftDescription,
  draftPriority,
  setDraftPriority,
  submitting,
  feedbackError,
  onSubmit,
  onCancel,
}) => (
  <div className="max-w-2xl">
    <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-black">{heading}</h2>
    <p className="mt-1 text-xs text-zinc-500">
      Submissions sync live across the workspace feedback board.
    </p>

    <form
      onSubmit={onSubmit}
      className="mt-5 p-6 rounded-xl border border-zinc-200 bg-white space-y-4"
    >
      <div>
        <label htmlFor="feedback-title-input" className="block text-xs font-semibold text-black mb-1.5">
          Summary
        </label>
        <input
          id="feedback-title-input"
          type="text"
          required
          maxLength={160}
          value={draftTitle}
          onChange={(e) => setDraftTitle(e.target.value)}
          placeholder={
            activeKind === 'bug_report'
              ? 'Short description of the issue...'
              : 'Short summary of the requested feature...'
          }
          className="w-full px-3.5 py-2 rounded-lg border border-zinc-200 bg-white text-xs text-black placeholder:text-zinc-400 focus:outline-none focus:border-black"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold text-black mb-1.5">Priority</label>
        <div className="flex flex-wrap gap-1.5">
          {FEEDBACK_PRIORITY_OPTIONS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setDraftPriority(p.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                draftPriority === p.id
                  ? 'bg-[#09090B] text-white border-black'
                  : 'bg-white text-zinc-700 border-zinc-200 hover:border-black'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label htmlFor="feedback-desc-input" className="block text-xs font-semibold text-black mb-1.5">
          Details
        </label>
        <textarea
          id="feedback-desc-input"
          rows={5}
          maxLength={4000}
          value={draftDescription}
          onChange={(e) => setDraftDescription(e.target.value)}
          placeholder={
            activeKind === 'bug_report'
              ? 'Steps to reproduce, expected behavior, and observed behavior...'
              : 'Explain the workflow need and expected benefit...'
          }
          className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 bg-white text-xs text-black placeholder:text-zinc-400 focus:outline-none focus:border-black"
        />
      </div>

      {feedbackError && <p className="text-xs text-black font-medium">{feedbackError}</p>}

      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-60"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{submitting ? 'Submitting...' : submitLabel}</span>
        </button>

        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 rounded-lg border border-zinc-200 bg-white hover:border-black text-xs font-medium text-zinc-700 hover:text-black transition-colors cursor-pointer"
        >
          Cancel
        </button>
      </div>
    </form>
  </div>
);
