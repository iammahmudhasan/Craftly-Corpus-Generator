import React, { useState } from 'react';
import { Loader2, Star, X } from 'lucide-react';
import { EXEMPLAR_MIN_OVERALL } from '../review.constants';
import { useExemplarAdmin } from '../reviewCoaching.controller';
import { ReviewCaseViewer } from './ReviewCaseViewer';

const rowBtn = 'h-8 rounded-lg border border-zinc-200 px-3 text-[12px] font-semibold text-zinc-700 hover:border-black disabled:opacity-60 cursor-pointer';

/** Feature excellent human-approved cases as anonymous examples for all contributors. */
export const ExemplarAdminSection: React.FC<{ refreshKey: number }> = ({ refreshKey }) => {
  const a = useExemplarAdmin(refreshKey);
  const [note, setNote] = useState('');

  return (
    <div className="space-y-4">
      {a.error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">{a.error}</p>}

      {a.open && (
        <section className="space-y-3 rounded-2xl border border-black bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[14px] font-semibold text-black">
              Preview #{a.open.candidate.corpus_seq ?? '—'} · {a.open.candidate.case_id} · {a.open.candidate.final_overall.toFixed(2)}
            </p>
            <button type="button" aria-label="Close preview" onClick={a.close} className="rounded p-1 text-zinc-500 hover:text-black cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
          {a.open.error && <p className="text-[13px] text-rose-700">{a.open.error}</p>}
          {!a.open.reviewCase && !a.open.error && (
            <p className="flex items-center gap-2 text-[13px] text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Opening the case…
            </p>
          )}
          {a.open.reviewCase && (
            <>
              <div className="max-h-[520px] overflow-y-auto rounded-xl border border-zinc-100 p-3">
                <ReviewCaseViewer reviewCase={a.open.reviewCase} highlights={[]} />
              </div>
              <form
                className="flex flex-wrap gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (await a.feature(note)) setNote('');
                }}
              >
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value.slice(0, 1000))}
                  placeholder="Why is this a good example? (shown to contributors)"
                  className="h-10 min-w-0 flex-1 rounded-xl border border-zinc-200 px-3 text-[13px] focus:border-black focus:outline-none"
                />
                <button type="submit" disabled={a.saving} className="inline-flex h-10 items-center gap-2 rounded-xl bg-black px-4 text-[13px] font-semibold text-white disabled:opacity-60 cursor-pointer">
                  {a.saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Star className="h-4 w-4" />} Feature
                </button>
              </form>
            </>
          )}
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white">
        <header className="border-b border-zinc-100 px-4 py-3.5">
          <h3 className="text-[14px] font-semibold text-black">Candidates</h3>
          <p className="text-[12px] text-zinc-500">Approved cases with a final score of {EXEMPLAR_MIN_OVERALL} or more. The author stays hidden from contributors.</p>
        </header>
        {a.candidates.length === 0 ? (
          <p className="px-4 py-6 text-center text-[13px] text-zinc-500">No candidates yet.</p>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {a.candidates.map((c) => (
              <li key={`${c.upload_id}:${c.case_id}`} className="flex items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1 truncate text-[13px] text-black">
                  #{c.corpus_seq ?? '—'} · <span className="font-mono text-[12px]">{c.case_id}</span> · <span className="text-zinc-500">{c.task ?? '—'}</span>
                </span>
                <span className="text-[12px] font-semibold tabular-nums text-emerald-700">{c.final_overall.toFixed(2)}</span>
                <button type="button" onClick={() => void a.preview(c)} className={rowBtn}>
                  Preview
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white">
        <h3 className="border-b border-zinc-100 px-4 py-3.5 text-[14px] font-semibold text-black">Featured ({a.featured.filter((e) => e.is_active).length})</h3>
        {a.featured.length === 0 ? (
          <p className="px-4 py-6 text-center text-[13px] text-zinc-500">Nothing featured yet.</p>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {a.featured.map((e) => (
              <li key={e.id} className={`flex items-center gap-3 px-4 py-2.5 ${e.is_active ? '' : 'opacity-60'}`}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] text-black">
                    {e.task} · <span className="font-mono text-[12px]">{e.content.caseId}</span> · {e.overall.toFixed(2)}
                  </span>
                  {e.note && <span className="block truncate text-[11.5px] text-zinc-500">{e.note}</span>}
                </span>
                <button type="button" onClick={() => void a.toggle(e)} className={rowBtn}>
                  {e.is_active ? 'Hide' : 'Show'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
