import React, { useCallback, useState } from 'react';
import { BookOpen, Download, GraduationCap, Pencil } from 'lucide-react';
import { Banner, Empty, SMALL_LIGHT } from '../../../components/formControls';
import { LANGS, WORDS } from '../handbooks.constants';
import { useHandbook, useHandbookDrafts, useHandbookLang, useMyPosition } from '../handbooks.controller';
import { draftDoc, firstHandbook, ownArea, visibleHandbooks } from '../handbooks.model';
import { HandbookEditor } from './HandbookEditor';
import { HandbookPrint } from './HandbookPrint';
import { HandbookText } from './HandbookText';

interface Props {
  /** null: the reader has no department; then nothing is shown unless they have a book. */
  department: string | null;
  userId: string;
  /** The Chairman and the CEOs: every book, drafts too. */
  seesAll: boolean;
  /** The department a chief or head leads. */
  leads: string | null;
}

/** The handbook and the learning book of a position, in Bangla or English (docs/decisions/0049). */
export const PositionHandbook: React.FC<Props> = ({ department, userId, seesAll, leads }) => {
  const { mine, error: positionError } = useMyPosition();
  const { lang, setLang } = useHandbookLang(userId);
  const [picked, setPicked] = useState<string | null>(null);
  const [part, setPart] = useState(0);
  const [printing, setPrinting] = useState(false);
  const [editing, setEditing] = useState(false);
  const stopPrinting = useCallback(() => setPrinting(false), []);

  const list = mine === undefined ? [] : visibleHandbooks({ mine, seesAll, leads, department });
  const entry = list.find((h) => h.key === picked) ?? firstHandbook(list, mine ?? null);
  const { book, source, error, take } = useHandbook(entry?.key ?? null, lang);
  const { drafts, refresh, published } = useHandbookDrafts(seesAll);
  const words = WORDS;

  if (!department && !entry) return null;
  if (mine === undefined) return <p className="text-[13px] text-zinc-600">Loading…</p>;
  if (!entry) {
    return positionError ? <Banner banner={{ kind: 'err', text: positionError }} /> : <Empty icon={GraduationCap} title={words.none} text={words.noneText} />;
  }

  const writing = editing && seesAll;
  const hasDraft = (key: string) => LANGS.some((l) => drafts.has(draftDoc(key, l.id)));
  const stopWriting = () => { setEditing(false); refresh(); };
  const updated = source?.savedAt ? new Date(source.savedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : book?.updated;
  const shown = book?.parts[Math.min(part, book.parts.length - 1)];
  const work = book && shown === book.parts[0] ? ownArea(book, entry.key, mine) : null;
  return (
    <section aria-label={entry.title} className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] font-medium uppercase tracking-wide text-zinc-500">{entry.team}</p>
          {list.length > 1 ? (
            <label className="mt-1 block">
              <span className="sr-only">{words.pick}</span>
              <select value={entry.key} disabled={writing} onChange={(e) => { setPicked(e.target.value); setPart(0); }} className="h-10 max-w-full cursor-pointer rounded-lg border border-zinc-300 bg-white px-3 text-[15px] font-semibold text-black disabled:opacity-50">
                {[...new Set(list.map((h) => h.team))].map((team) => (
                  <optgroup key={team} label={team}>
                    {list.filter((h) => h.team === team).map((h) => <option key={h.key} value={h.key}>{h.title}{!h.published || hasDraft(h.key) ? ' (draft)' : ''}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
          ) : (
            <h2 className="mt-1 text-[18px] font-bold text-black">{entry.title}</h2>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Language" className="flex rounded-lg bg-zinc-100 p-1">
            {LANGS.map((l) => (
              <button key={l.id} type="button" aria-pressed={lang === l.id} disabled={writing} onClick={() => setLang(l.id)} className={`h-8 cursor-pointer rounded-md px-3 text-[13px] font-medium ${lang === l.id ? 'bg-ink text-white' : 'text-zinc-700 hover:text-black'}`}>
                {l.label}
              </button>
            ))}
          </div>
          {seesAll && !writing && (
            <button type="button" disabled={!book} onClick={() => setEditing(true)} className={SMALL_LIGHT}>
              <Pencil className="h-4 w-4" aria-hidden="true" /> {words.edit}
            </button>
          )}
          <button type="button" disabled={!book || writing} onClick={() => setPrinting(true)} className={SMALL_LIGHT}>
            <Download className="h-4 w-4" aria-hidden="true" /> {words.download}
          </button>
        </div>
      </div>

      {!entry.published && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">{words.draft}</p>}
      {!writing && drafts.has(draftDoc(entry.key, lang)) && (
        <p className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
          {words.waiting} <button type="button" onClick={() => setEditing(true)} className="min-h-8 cursor-pointer font-medium underline underline-offset-2">{words.resume}</button>
        </p>
      )}
      {error && <div className="mt-3"><Banner banner={{ kind: 'err', text: error }} /></div>}

      {book && (
        <>
          <div role="tablist" aria-label={entry.title} className="mt-4 flex gap-1 border-b border-zinc-200">
            {book.parts.map((p, i) => {
              const on = shown === p;
              const Icon = i === 0 ? BookOpen : GraduationCap;
              return (
                <button key={p.title} type="button" role="tab" aria-selected={on} onClick={() => setPart(i)} className={`-mb-px flex h-11 cursor-pointer items-center gap-2 border-b-2 px-3 text-[14px] font-medium ${on ? 'border-black text-black' : 'border-transparent text-zinc-600 hover:text-black'}`}>
                  <Icon className="h-4 w-4" aria-hidden="true" /> {p.title}
                </button>
              );
            })}
          </div>
          {writing && source && (
            <HandbookEditor
              bookKey={entry.key}
              lang={lang}
              part={Math.min(part, book.parts.length - 1)}
              parts={book.parts.map((p) => p.title)}
              source={source}
              onPublished={(next) => { take(next); published(draftDoc(entry.key, lang)); setEditing(false); }}
              onClose={stopWriting}
            />
          )}
          {work && !writing && (
            <section aria-label={words.yourWork} className="mt-4 rounded-xl border border-zinc-300 bg-zinc-50 p-4">
              <p className="text-[12px] font-medium text-zinc-600">{words.yourWork}</p>
              {work.title ? <h3 className="mt-0.5 text-[16px] font-bold text-black">{work.title}</h3> : <p className="mt-1 text-[14px] text-black">{words.workNotChosen}</p>}
              {work.blocks.length > 0 && <div className="mt-2"><HandbookText blocks={work.blocks} /></div>}
            </section>
          )}
          {shown && !writing && <div role="tabpanel" className="pt-4"><HandbookText blocks={shown.blocks} /></div>}
          <p className="mt-6 text-[12px] text-zinc-500">{words.updated} {updated}</p>
          {printing && <HandbookPrint book={{ ...book, updated: updated ?? book.updated }} position={entry.title} onDone={stopPrinting} />}
        </>
      )}
    </section>
  );
};
