import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Banner, SMALL_DARK, SMALL_LIGHT } from '../../../components/formControls';
import { useSubjects } from '../subjects.controller';
import { count, neediestFirst, subjectLine } from '../subjects.model';
import type { SubjectPerson } from '../subjects.types';

/** Training: the member's subject, the line for the AI chat, and which subjects need somebody (docs/decisions/0052). */
export const SubjectsCard: React.FC = () => {
  const { board, error, busy, choose } = useSubjects();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  if (!board) return error ? <Banner banner={{ kind: 'err', text: error }} /> : null;

  const mine = board.subjects.find((s) => s.key === board.mine);
  const listed = neediestFirst(board.subjects);
  const copy = async () => {
    if (!mine) return;
    await navigator.clipboard.writeText(subjectLine(mine)).then(() => setCopied(true), () => undefined);
    window.setTimeout(() => setCopied(false), 2000);
  };
  const assign = (person: SubjectPerson, now?: string) => (
    <select key={`${person.id}.${now ?? ''}`} aria-label={`Subject of ${person.name ?? 'this member'}`} value={now ?? ''} disabled={busy} onChange={(e) => void choose(e.target.value, person.id)} className="h-9 w-full min-w-0 cursor-pointer rounded-lg border border-zinc-300 bg-white px-2 text-[13px] text-black sm:w-60">
      {!now && <option value="" disabled>Choose a subject</option>}
      {(now ? board.subjects : listed).map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
    </select>
  );

  return (
    <section aria-label="Subjects" className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold text-black">{mine ? `Your subject: ${mine.name}` : 'Choose your subject'}</h2>
          <p className="mt-0.5 text-[13px] leading-relaxed text-zinc-600">
            {mine ? 'Paste its line into the AI chat together with the prompt and the checker.' : 'Everyone writes about a different field, so that our batches do not repeat each other.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {mine && (
            <button type="button" onClick={() => void copy()} className={SMALL_DARK}>
              {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />} {copied ? 'Copied' : 'Copy the line'}
            </button>
          )}
          <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={mine ? SMALL_LIGHT : SMALL_DARK}>{open ? 'Close' : 'All subjects'}</button>
        </div>
      </div>
      {error && <div className="mt-3"><Banner banner={{ kind: 'err', text: error }} /></div>}
      {open && (
        <>
          <p className="mt-4 text-[12px] text-zinc-600">The subjects that need somebody most come first. ZIPs are those uploaded by members while they had the subject.</p>
          <ul className="mt-2 divide-y divide-zinc-100">
            {listed.map((s) => (
              <li key={s.key} className="py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-black">{s.name} <span className="font-normal text-zinc-600">{s.name_bn}</span></p>
                    <p className="mt-0.5 text-[12px] leading-relaxed text-zinc-600">{s.covers}</p>
                    <p className="mt-0.5 text-[12px] text-zinc-600">{s.people.length ? count(s.people.length, 'member') : 'Nobody yet'} · {count(s.archives, 'ZIP')}</p>
                  </div>
                  {s.key === board.mine
                    ? <span className="shrink-0 rounded-lg bg-emerald-50 px-3 py-2 text-[13px] font-medium text-emerald-900">Yours</span>
                    : <button type="button" disabled={busy} aria-label={`Take ${s.name}`} onClick={() => void choose(s.key)} className={`${SMALL_LIGHT} shrink-0`}>Take</button>}
                </div>
                {s.people.length > 0 && (board.can_assign ? (
                  <ul className="mt-2 space-y-2">
                    {s.people.map((p) => <li key={p.id} className="flex flex-col gap-1 text-[13px] text-black sm:flex-row sm:items-center sm:justify-between"><span className="truncate">{p.name}</span>{assign(p, s.key)}</li>)}
                  </ul>
                ) : <p className="mt-1 text-[12px] text-zinc-700">{s.people.map((p) => p.name).join(', ')}</p>)}
              </li>
            ))}
          </ul>
          {board.waiting && board.waiting.length > 0 && (
            <div className="mt-3 rounded-xl bg-paper p-4">
              <h3 className="text-[13px] font-semibold text-black">Upload without a subject ({board.waiting.length})</h3>
              <ul className="mt-2 space-y-2">
                {board.waiting.map((p) => <li key={p.id} className="flex flex-col gap-1 text-[13px] text-black sm:flex-row sm:items-center sm:justify-between"><span className="truncate">{p.name}</span>{assign(p)}</li>)}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
};
