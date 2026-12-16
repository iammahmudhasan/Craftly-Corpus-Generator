import React, { useId } from 'react';
import { Check } from 'lucide-react';
import { PROMPT_UPDATE_STEPS } from '../promptRelease.constants';
import type { PromptReleaseNote } from '../promptChangelog.model';

/** "What changed" and "What to do next" columns of the prompt update notice. */
export const PromptReleaseDetails: React.FC<{ note: PromptReleaseNote | null }> = ({ note }) => {
  const id = useId();
  return (
  <div className="grid gap-6 md:grid-cols-2">
    <section aria-labelledby={`${id}-changes`}>
      <h3 id={`${id}-changes`} className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
        What changed
      </h3>
      {note ? (
        <ul className="mt-3 space-y-2.5">
          {note.changes.map((change) => (
            <li key={change} className="flex gap-2.5 text-[13px] leading-relaxed text-zinc-800">
              <Check className="mt-[3px] h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>{change}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-[13px] leading-relaxed text-zinc-500">
          Release notes for this version are being published and will appear here shortly.
        </p>
      )}
    </section>
    <section aria-labelledby={`${id}-steps`}>
      <h3 id={`${id}-steps`} className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
        What to do next
      </h3>
      <ol className="mt-3 space-y-2.5">
        {PROMPT_UPDATE_STEPS.map((step, i) => (
          <li key={step} className="flex gap-2.5 text-[13px] leading-relaxed text-zinc-800">
            <span
              className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-[11px] font-semibold text-zinc-700"
              aria-hidden="true"
            >
              {i + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </section>
  </div>
  );
};

/** "2026-12-16" → "Dec 16, 2026" (empty when the date is missing or invalid). */
export function formatReleaseDate(iso: string | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(date);
}
