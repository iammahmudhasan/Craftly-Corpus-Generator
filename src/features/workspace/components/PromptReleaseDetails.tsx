import React, { useId, useState } from 'react';
import { Check } from 'lucide-react';
import { PROMPT_UPDATE_STEPS } from '../promptRelease.constants';
import type { PromptReleaseNote } from '../promptChangelog.model';

const VISIBLE_RELEASES = 3;

/** "2026-12-16" → "Dec 16, 2026" (empty when the date is missing or invalid). */
export function formatReleaseDate(iso: string | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(date);
}

const Heading: React.FC<{ id: string; children: React.ReactNode }> = ({ id, children }) => (
  <h3 id={id} className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
    {children}
  </h3>
);

/** Release history, newest first: a date header per update with its changes below. */
export const PromptReleaseHistory: React.FC<{ notes: readonly PromptReleaseNote[]; activeHash: string }> = ({
  notes,
  activeHash,
}) => {
  const id = useId();
  const [showAll, setShowAll] = useState(false);
  const pending = Boolean(activeHash) && !notes.some((n) => n.hash === activeHash);
  const visible = showAll ? notes : notes.slice(0, VISIBLE_RELEASES);

  return (
    <section aria-labelledby={id}>
      <Heading id={id}>Release notes</Heading>
      <ol className="mt-4">
        {pending && (
          <TimelineItem date="Latest" badge="Current" last={visible.length === 0}>
            <p className="text-[13px] leading-relaxed text-zinc-500">
              Notes for this version are being published and will appear here shortly.
            </p>
          </TimelineItem>
        )}
        {visible.map((note, i) => (
          <TimelineItem
            key={note.hash}
            date={formatReleaseDate(note.date) || note.title}
            badge={note.hash === activeHash ? 'Current' : undefined}
            last={i === visible.length - 1}
          >
            <ul className="space-y-2">
              {note.changes.map((change) => (
                <li key={change} className="flex gap-2.5 text-[13px] leading-relaxed text-zinc-800">
                  <Check className="mt-[3px] h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span>{change}</span>
                </li>
              ))}
            </ul>
          </TimelineItem>
        ))}
      </ol>
      {notes.length === 0 && !pending && <p className="text-[13px] text-zinc-500">No release notes yet.</p>}
      {notes.length > VISIBLE_RELEASES && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="ml-5 mt-1 text-xs font-medium text-zinc-600 underline-offset-2 hover:text-black hover:underline cursor-pointer"
        >
          {showAll ? 'Show fewer updates' : `Show ${notes.length - VISIBLE_RELEASES} older update${notes.length - VISIBLE_RELEASES === 1 ? '' : 's'}`}
        </button>
      )}
    </section>
  );
};

const TimelineItem: React.FC<{ date: string; badge?: string; last: boolean; children: React.ReactNode }> = ({
  date,
  badge,
  last,
  children,
}) => (
  <li className="relative pb-6 pl-6 last:pb-2">
    {!last && <span className="absolute left-[4px] top-3 bottom-0 w-px bg-zinc-200" aria-hidden="true" />}
    <span
      className={`absolute left-0 top-[5px] h-[9px] w-[9px] rounded-full ring-4 ring-white ${badge ? 'bg-black' : 'bg-zinc-300'}`}
      aria-hidden="true"
    />
    <div className="mb-2.5 flex items-center gap-2">
      <time className="text-[13px] font-semibold text-black">{date}</time>
      {badge && (
        <span className="rounded-full bg-zinc-900 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-white">
          {badge}
        </span>
      )}
    </div>
    {children}
  </li>
);

/** The steps every contributor follows after a prompt update. */
export const PromptUpdateSteps: React.FC = () => {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <Heading id={id}>What to do after an update</Heading>
      <ol className="mt-4 space-y-2.5">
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
  );
};
