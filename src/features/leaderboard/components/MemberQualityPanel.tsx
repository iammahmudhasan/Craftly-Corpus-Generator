import React, { useState } from 'react';
import { ChevronDown, Lock, RefreshCw } from 'lucide-react';
import { UserAvatar } from '../../../components/UserAvatar';
import { useMemberQuality } from '../quality.controller';
import { SCORE_PARTS, formatPct } from '../quality.model';
import type { QualityLabel, QualitySort, ScoredMember } from '../quality.types';

const LABELS: Record<QualityLabel, { text: string; className: string }> = {
  original: { text: 'Original', className: 'border border-zinc-300 text-black' },
  partly: { text: 'Partly augmented', className: 'bg-zinc-200 text-black' },
  augmented: { text: 'Augmented', className: 'bg-ink text-white' },
  unknown: { text: 'Not measured', className: 'border border-dashed border-zinc-300 text-zinc-500' },
};

const SORTS: { id: QualitySort; text: string }[] = [
  { id: 'score', text: 'Score' },
  { id: 'archives', text: 'Uploads' },
  { id: 'augmented', text: 'Augmented' },
];

const count = (n: number) => n.toLocaleString();

const Label: React.FC<{ member: ScoredMember }> = ({ member: m }) => (
  <>
    <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${LABELS[m.label].className}`}>{LABELS[m.label].text}</span>
    <span className="whitespace-nowrap text-[11px] tabular-nums text-zinc-500">{formatPct(m.augmentedPct)} repeated</span>
  </>
);

const Part: React.FC<{ name: string; points: number; of: number; children: React.ReactNode }> = ({ name, points, of, children }) => (
  <div className="min-w-0">
    <div className="flex items-baseline justify-between gap-2 text-xs">
      <span className="font-semibold text-black">{name}</span>
      <span className="tabular-nums text-zinc-500">
        {Math.round(points)} of {of}
      </span>
    </div>
    <div className="mt-1.5 h-1.5 rounded-full bg-zinc-100 overflow-hidden">
      <div className="h-full rounded-full bg-black" style={{ width: `${(100 * points) / of}%` }} />
    </div>
    <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">{children}</p>
  </div>
);

const Details: React.FC<{ member: ScoredMember }> = ({ member: m }) => (
  <div className="px-4 pb-4 pt-1 space-y-4">
    {m.parts && (
      <div className="grid gap-4 sm:grid-cols-3">
        <Part name="Original" points={m.parts.original} of={SCORE_PARTS.original}>
          {count(m.repeated)} of {count(m.compared)} cases repeat another case with other names or numbers. Last 7 days: {formatPct(m.weekPct)}.
        </Part>
        <Part name="Checked" points={m.parts.checked} of={SCORE_PARTS.checked}>
          Pages, tool results and numbers were replayed in {count(m.checked)} of {count(m.cases)} cases; {count(m.failed)} failed.
        </Part>
        <Part name="No known fault" points={m.parts.clean} of={SCORE_PARTS.clean}>
          {count(m.flagged)} cases are marked as broken, for example a quote that is not on its page.
        </Part>
      </div>
    )}
    <p className="text-[11px] leading-relaxed text-zinc-500">
      In {count(m.augmented_archives)} archives a fifth or more of the cases repeat another. {count(m.refused_attempts)} upload attempts were refused as templated.{' '}
      {m.old_archives > 0 && <>{count(m.old_archives)} archives are in the old format and not scored. </>}
      {m.reviewed > 0 ? `People approved ${count(m.approved)} of ${count(m.reviewed)} reviewed cases.` : 'No person has reviewed a case yet.'}
    </p>
  </div>
);

/** How good each member's corpora are. Shown to the CEOs; the database refuses everybody else. */
export const MemberQualityPanel: React.FC = () => {
  const { members, error, loading, sort, setSort, load } = useMemberQuality();
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <p className="flex items-start gap-1.5 text-xs leading-relaxed text-zinc-500">
          <Lock className="mt-0.5 w-3.5 h-3.5 shrink-0" />
          <span>Only CEOs see this. Measured by machine; it does not say whether an answer is well written.</span>
        </p>
        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg border border-zinc-200 p-0.5" role="group" aria-label="Sort by">
            {SORTS.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={sort === s.id}
                onClick={() => setSort(s.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${sort === s.id ? 'bg-ink text-white' : 'text-zinc-500 hover:text-black'}`}
              >
                {s.text}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh scores" className="p-2 rounded-lg border border-zinc-200 text-black hover:border-black cursor-pointer disabled:opacity-50">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && <p role="alert" className="rounded-xl border border-zinc-200 bg-paper px-4 py-3 text-xs text-black">The scores could not be loaded: {error}</p>}
      {!members && !error && <p className="py-8 text-center text-xs text-zinc-500">Loading scores...</p>}
      {members?.length === 0 && <p className="py-8 text-center text-xs text-zinc-500">Nobody has uploaded yet.</p>}

      {members && members.length > 0 && (
        <ul className="rounded-xl border border-zinc-200 divide-y divide-zinc-100 overflow-hidden">
          {members.map((m) => (
            <li key={m.user_id} className={open === m.user_id ? 'bg-paper' : 'bg-white'}>
              <button
                type="button"
                aria-expanded={open === m.user_id}
                onClick={() => setOpen(open === m.user_id ? null : m.user_id)}
                className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-paper cursor-pointer"
              >
                <span className="w-10 shrink-0 text-xl font-bold tracking-tight tabular-nums text-black">{m.score ?? '–'}</span>
                <UserAvatar name={m.name} avatarUrl={m.avatar_url} size="sm" tone="light" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-black">{m.name}</span>
                  <span className="block truncate text-[11px] tabular-nums text-zinc-500">
                    {count(m.archives)} archives, {count(m.cases)} cases{m.fewCases ? ', too few to judge' : ''}
                  </span>
                  <span className="mt-1 flex items-center gap-2 sm:hidden"><Label member={m} /></span>
                </span>
                <span className="hidden sm:flex shrink-0 flex-col items-end gap-0.5"><Label member={m} /></span>
                <ChevronDown className={`w-4 h-4 shrink-0 text-zinc-400 transition-transform ${open === m.user_id ? 'rotate-180' : ''}`} />
              </button>
              {open === m.user_id && <Details member={m} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
