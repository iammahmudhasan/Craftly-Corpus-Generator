import React, { useState } from 'react';
import { Banner, FIELD, SMALL_DARK, SMALL_LIGHT, TEXT_BUTTON } from '../../../components/formControls';
import { EDITOR_WORDS } from '../handbooks.constants';
import { useHandbookEditor } from '../handbooks.controller';
import { asPart, parseBlocks } from '../handbooks.model';
import type { HandbookLang, HandbookSource } from '../handbooks.types';
import { HandbookText } from './HandbookText';

interface Props {
  bookKey: string;
  lang: HandbookLang;
  part: number;
  /** The names of the parts, to say which ones the draft changes. */
  parts: string[];
  source: HandbookSource;
  onPublished: (next: HandbookSource) => void;
  onClose: () => void;
}

const day = (at: string) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** The Chairman and the CEOs write a draft of a book and publish it when it is ready (docs/decisions/0050, 0051). */
export const HandbookEditor: React.FC<Props> = ({ bookKey, lang, part, parts, source, onPublished, onClose }) => {
  const editor = useHandbookEditor(bookKey, lang, part, source, onPublished);
  const [looking, setLooking] = useState(false);
  const [asking, setAsking] = useState<'publish' | 'discard' | null>(null);
  const words = EDITOR_WORDS[lang];
  if (!editor.ready) return <div className="pt-4">{editor.error ? <Banner banner={{ kind: 'err', text: editor.error }} /> : <p className="text-[13px] text-zinc-600">…</p>}</div>;
  const changed = editor.changed.length > 0;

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
        <div className="mt-3 rounded-xl border border-zinc-200 p-4"><HandbookText blocks={parseBlocks(asPart(editor.text))} /></div>
      ) : (
        <>
          <textarea aria-label={words.text} value={editor.text} disabled={editor.busy} onChange={(e) => { editor.change(e.target.value); setAsking(null); }} className={`${FIELD} mt-3 h-[60vh] resize-y py-3 leading-relaxed`} />
          <p className="mt-2 text-[12px] leading-relaxed text-zinc-600">{words.help}</p>
        </>
      )}
      <p role="status" className="mt-3 text-[13px] text-zinc-700">{editor.state === 'same' && changed ? words.saved : words[editor.state]}</p>
      {changed && <p className="mt-1 text-[13px] text-zinc-700">{words.changed} {editor.changed.map((i) => parts[i]).join(', ')}</p>}
      {(editor.error || (editor.short && changed)) && <div className="mt-3"><Banner banner={{ kind: 'err', text: editor.error ?? words.short }} /></div>}
      {asking === 'publish' ? (
        <div className="mt-4 rounded-xl border border-black p-4">
          <p className="text-[14px] leading-relaxed text-black">{words.publishAsk}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={editor.busy} onClick={() => void editor.publish()} className={SMALL_DARK}>{words.publish}</button>
            <button type="button" disabled={editor.busy} onClick={() => setAsking(null)} className={SMALL_LIGHT}>{words.notYet}</button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" disabled={editor.busy || !changed || editor.short} onClick={() => setAsking('publish')} className={SMALL_DARK}>{words.publish}…</button>
          <button type="button" disabled={editor.busy} onClick={() => void editor.close().then((saved) => saved && onClose())} className={SMALL_LIGHT}>{words.close}</button>
          {changed && (
            <button type="button" disabled={editor.busy} onClick={() => (asking === 'discard' ? void editor.throwAway().then((done) => done && onClose()) : setAsking('discard'))} className={`${TEXT_BUTTON} ml-auto`}>
              {asking === 'discard' ? words.discardAsk : words.discard}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
