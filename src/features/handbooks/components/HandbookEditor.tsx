import React, { useState } from 'react';
import { Banner, FIELD, SMALL_DARK, SMALL_LIGHT } from '../../../components/formControls';
import { EDITOR_WORDS } from '../handbooks.constants';
import { useHandbookEditor } from '../handbooks.controller';
import { parseBlocks, partProblem } from '../handbooks.model';
import type { HandbookLang, HandbookSource } from '../handbooks.types';
import { HandbookText } from './HandbookText';

interface Props {
  bookKey: string;
  lang: HandbookLang;
  part: number;
  source: HandbookSource;
  onSaved: (next: HandbookSource) => void;
  onClose: () => void;
}

const day = (at: string) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** The Chairman and the CEOs write in one part of a book. Every save is a new version (docs/decisions/0050). */
export const HandbookEditor: React.FC<Props> = ({ bookKey, lang, part, source, onSaved, onClose }) => {
  const editor = useHandbookEditor(bookKey, lang, part, source, onSaved);
  const [looking, setLooking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const words = EDITOR_WORDS[lang];
  const problem = partProblem(editor.text);

  return (
    <div className="pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={words.text} className="flex rounded-lg bg-zinc-100 p-1">
          {[false, true].map((look) => (
            <button key={String(look)} type="button" aria-pressed={looking === look} onClick={() => setLooking(look)} className={`h-8 cursor-pointer rounded-md px-3 text-[13px] font-medium ${looking === look ? 'bg-ink text-white' : 'text-zinc-700 hover:text-black'}`}>
              {look ? words.look : words.write}
            </button>
          ))}
        </div>
        {editor.versions.length > 0 && (
          <select aria-label={words.older} value="" disabled={editor.busy} onChange={(e) => void editor.bringBack(Number(e.target.value))} className="h-10 max-w-full cursor-pointer rounded-lg border border-zinc-300 bg-white px-3 text-[13px] text-black">
            <option value="" disabled>{words.older}</option>
            {editor.versions.filter((v) => v.body).map((v) => <option key={v.id} value={v.id}>{day(v.saved_at)}{v.saved_by ? `, ${v.saved_by}` : ''}</option>)}
            <option value="0">{words.original}</option>
          </select>
        )}
      </div>
      {looking ? (
        <div className="mt-3 rounded-xl border border-zinc-200 p-4"><HandbookText blocks={parseBlocks(editor.text)} /></div>
      ) : (
        <>
          <textarea aria-label={words.text} value={editor.text} onChange={(e) => { editor.setText(e.target.value); setLeaving(false); }} className={`${FIELD} mt-3 h-[60vh] resize-y py-3 leading-relaxed`} />
          <p className="mt-2 text-[12px] leading-relaxed text-zinc-600">{words.help}</p>
        </>
      )}
      {(editor.error || (problem && editor.dirty)) && <div className="mt-3"><Banner banner={{ kind: 'err', text: editor.error ?? words[problem!] }} /></div>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={editor.busy || !editor.dirty || !!problem} onClick={() => void editor.save()} className={SMALL_DARK}>{editor.busy ? words.saving : words.save}</button>
        <button type="button" disabled={editor.busy} onClick={() => (editor.dirty && !leaving ? setLeaving(true) : onClose())} className={SMALL_LIGHT}>{leaving ? words.discard : words.cancel}</button>
      </div>
    </div>
  );
};
