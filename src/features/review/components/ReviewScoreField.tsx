import React from 'react';
import type { RubricCriterion } from '../review.rubric';

/** One rubric criterion: 1–5 buttons and the anchor text for the chosen (or hovered) score. */
export const ReviewScoreField: React.FC<{
  criterion: RubricCriterion;
  value: number | undefined;
  /** Highlighted as the criterion the 1–5 keys score. */
  active?: boolean;
  onChange: (score: number) => void;
}> = ({ criterion, value, active = false, onChange }) => {
  const [hover, setHover] = React.useState<number | null>(null);
  const shown = hover ?? value ?? null;
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  return (
    <div ref={ref} className={`-mx-2 rounded-xl px-2 py-1.5 transition-colors ${active ? 'bg-zinc-50 ring-1 ring-zinc-300' : ''}`}>
    <fieldset>
      <legend className="flex w-full items-baseline justify-between gap-2">
        <span className="text-[13px] font-semibold text-black">{criterion.label}</span>
        <span className="text-[11px] tabular-nums text-zinc-400">{value ?? '–'}/5</span>
      </legend>
      <p className="mb-1.5 text-[11px] leading-snug text-zinc-500">{criterion.hint}</p>
      <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label={criterion.label} onMouseLeave={() => setHover(null)}>
        {[1, 2, 3, 4, 5].map((n) => {
          const active = value === n;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={active}
              title={criterion.anchors[n - 1]}
              onMouseEnter={() => setHover(n)}
              onClick={() => onChange(n)}
              className={`h-9 rounded-lg border text-[13px] font-semibold tabular-nums transition-colors cursor-pointer ${
                active ? 'border-black bg-black text-white' : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-400'
              }`}
            >
              {n}
            </button>
          );
        })}
      </div>
      <p className={`mt-1 min-h-[16px] text-[11px] leading-snug ${shown ? 'text-zinc-700' : 'text-zinc-400'}`}>
        {shown ? `${shown} — ${criterion.anchors[shown - 1]}` : 'Hover a score to see what it means.'}
      </p>
    </fieldset>
    </div>
  );
};
