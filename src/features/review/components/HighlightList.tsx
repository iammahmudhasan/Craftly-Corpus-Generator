import React from 'react';
import { X } from 'lucide-react';
import { HIGHLIGHT_NOTE_MAX } from '../review.constants';
import type { ReviewHighlight } from '../review.types';

/** Flagged passages with an optional note each. */
export const HighlightList: React.FC<{
  value: readonly ReviewHighlight[];
  onChange: (list: ReviewHighlight[]) => void;
}> = ({ value, onChange }) => {
  if (value.length === 0) {
    return <p className="rounded-xl border border-dashed border-zinc-200 px-3 py-2.5 text-[11.5px] text-zinc-500">No flagged passages. Select text in the case to flag it.</p>;
  }
  return (
    <ol className="space-y-2">
      {value.map((h, i) => (
        <li key={`${h.message_index}-${i}`} className="rounded-xl border border-amber-200 bg-amber-50/60 p-2.5">
          <div className="flex items-start gap-2">
            <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-500 text-[9px] font-bold text-white">{i + 1}</span>
            <p className="min-w-0 flex-1 text-[11.5px] leading-snug text-zinc-800">
              <span className="text-zinc-500">{h.message_index < 0 ? 'Answer' : `Turn ${h.message_index + 1}`}: </span>
              “{h.quote.length > 140 ? `${h.quote.slice(0, 140)}…` : h.quote}”
            </p>
            <button
              type="button"
              aria-label="Remove flagged passage"
              onClick={() => onChange(value.filter((_, j) => j !== i))}
              className="rounded p-0.5 text-zinc-400 hover:text-black cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <input
            value={h.note}
            onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, note: e.target.value.slice(0, HIGHLIGHT_NOTE_MAX) } : x)))}
            placeholder="What is wrong here? (optional)"
            className="mt-2 h-8 w-full rounded-lg border border-amber-200 bg-white px-2.5 text-[12px] focus:border-black focus:outline-none"
          />
        </li>
      ))}
    </ol>
  );
};
