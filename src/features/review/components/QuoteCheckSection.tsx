import React from 'react';
import type { ReviewQuoteCheck } from '../review.types';

/**
 * Every quote beside the exhibit text at its span, so the reviewer sees at once whether the
 * source really says it. Broken quotes come first.
 */
export const QuoteCheckSection: React.FC<{ checks: readonly ReviewQuoteCheck[]; gateFlags?: readonly string[] }> = ({ checks, gateFlags }) => {
  if (checks.length === 0 && !gateFlags?.length) return null;
  const broken = checks.filter((q) => !q.ok).length;
  const ordered = [...checks].sort((a, b) => Number(a.ok) - Number(b.ok));
  return (
    <section aria-label="Quote check" className="space-y-2">
      <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
        Quote check · {broken === 0 ? `all ${checks.length} match their source` : `${broken} of ${checks.length} not in their source`}
      </h4>
      {gateFlags?.map((f) => (
        <p key={f} className="rounded-xl bg-red-50 px-3.5 py-2 text-[12.5px] text-red-800">
          <span className="font-semibold">Batch gate: </span>
          {f}
        </p>
      ))}
      {ordered.map((q) => (
        <div
          key={`${q.list}-${q.index}`}
          className={`rounded-xl border px-3.5 py-2.5 text-[12.5px] ${q.ok ? 'border-zinc-200 bg-white' : 'border-red-200 bg-red-50/60'}`}
        >
          <p className="mb-1 flex items-center gap-2 text-[11px] text-zinc-500">
            <span className={`font-semibold ${q.ok ? 'text-emerald-700' : 'text-red-700'}`}>{q.ok ? 'Matches' : 'Broken'}</span>
            <span className="font-mono">
              {q.list}[{q.index}] → {q.exhibitId || '?'}
            </span>
          </p>
          <p className="whitespace-pre-wrap break-words text-black">“{q.quote}”</p>
          {!q.ok && (
            <>
              <p className="mt-1 text-red-800">{q.reason}</p>
              {q.atSpan !== null && (
                <p className="mt-1 whitespace-pre-wrap break-words text-zinc-600">
                  <span className="font-semibold">Exhibit at that span: </span>“{q.atSpan}”
                </p>
              )}
            </>
          )}
        </div>
      ))}
    </section>
  );
};
