import React from 'react';
import { ERROR_TAG_LABELS, VERDICT_LABELS } from '../review.constants';
import { useGoldCases } from '../reviewAdmin.controller';
import { goldPassRate } from '../reviewAdmin.model';

/** Known-answer cases mixed into the queue to check reviewer accuracy. */
export const GoldCasesSection: React.FC<{ refreshKey: number }> = ({ refreshKey }) => {
  const { gold, error, toggle } = useGoldCases(refreshKey);
  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white">
      <header className="border-b border-zinc-100 px-4 py-3.5">
        <h3 className="text-[14px] font-semibold text-black">Gold cases</h3>
        <p className="text-[12px] text-zinc-500">Make one from a review in the Contributors tab. Reviewers never know which tasks are gold.</p>
      </header>
      {error && <p className="px-4 py-3 text-[13px] text-rose-700">{error}</p>}
      {gold.length === 0 ? (
        <p className="px-4 py-8 text-center text-[13px] text-zinc-500">No gold cases yet.</p>
      ) : (
        <ul className="divide-y divide-zinc-100">
          {gold.map((g) => {
            const rate = goldPassRate(g.passed, g.attempts);
            return (
              <li key={g.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 ${g.is_active ? '' : 'opacity-60'}`}>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-black">
                    #{g.corpus_seq ?? '—'} · <span className="font-mono text-[12px] font-normal">{g.case_id}</span>
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[11.5px] text-zinc-500">
                    <span className={`rounded-full px-2 py-0.5 font-semibold ${VERDICT_LABELS[g.expected_verdict].className}`}>
                      {VERDICT_LABELS[g.expected_verdict].label}
                    </span>
                    {g.expected_tags.map((t) => (
                      <span key={t} className="rounded-full bg-zinc-100 px-2 py-0.5">
                        {ERROR_TAG_LABELS[t] ?? t}
                      </span>
                    ))}
                  </p>
                </div>
                <p className="text-[12px] tabular-nums text-zinc-600">
                  {g.attempts ? `${g.passed}/${g.attempts} passed (${Math.round((rate ?? 0) * 100)}%)` : 'Not used yet'}
                </p>
                <button
                  type="button"
                  onClick={() => void toggle(g)}
                  className="h-8 rounded-lg border border-zinc-200 px-3 text-[12px] font-semibold text-zinc-700 hover:border-black cursor-pointer"
                >
                  {g.is_active ? 'Turn off' : 'Turn on'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
