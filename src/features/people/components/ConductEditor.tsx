import React, { useCallback, useState } from 'react';
import { Banner } from '../../../components/formControls';
import { CONDUCT_DRAFT, CONDUCT_DRAFT_OF, CONDUCT_TITLE, changedLines, ConductPreview, publishConduct } from '../../conduct';
import { useTextDraft } from '../../drafts';
import { useAction } from '../people.controller';
import type { PublishedConduct } from '../people.types';

interface Props {
  published: PublishedConduct | null;
  memberCount: number;
  onPublished: () => void;
}

const STATE = {
  same: 'The draft saves itself while you write. Nobody else sees it until you publish.',
  saving: 'Saving the draft…',
  saved: 'Draft saved. You can leave and go on later, on any device.',
  failed: 'The draft is not saved.',
};

/** The CEO writes and publishes the Code of Conduct. Whoever signed an earlier version is not asked again. */
export const ConductEditor: React.FC<Props> = (props) => {
  const saved = useTextDraft('conduct');
  if (!saved.draft) return saved.error ? <Banner banner={{ kind: 'err', text: saved.error }} /> : <p className="text-[13px] text-zinc-600">Loading…</p>;
  return <ConductForm {...props} saved={saved} />;
};

const ConductForm: React.FC<Props & { saved: ReturnType<typeof useTextDraft> }> = ({ published, memberCount, onPublished, saved }) => {
  const [title, setTitle] = useState(saved.draft?.title ?? published?.title ?? CONDUCT_TITLE);
  const [body, setBody] = useState(saved.draft?.body ?? (!published || published.version === CONDUCT_DRAFT_OF ? CONDUCT_DRAFT : published.body));
  const write = (nextTitle: string, nextBody: string) => {
    setTitle(nextTitle);
    setBody(nextBody);
    saved.write(nextBody, nextTitle);
  };
  const [preview, setPreview] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const closePreview = useCallback(() => setPreview(false), []);
  const action = useAction();
  const unchanged = published?.body === body.trim();
  const changes = published && !unchanged ? changedLines(published.body, body) : [];
  return (
    <div>
      <p className="rounded-2xl border border-zinc-200 bg-white px-5 py-4 text-[13px] leading-relaxed text-zinc-700">
        {published
          ? `Version ${published.version} was published on ${new Date(published.published_at).toLocaleDateString()}. ${published.signed} of ${memberCount} members have signed it.`
          : 'Nothing is published, so nobody is asked to sign. The text below is a draft: change it until it says what you want, then publish.'}
      </p>
      {published && !unchanged && (
        <section aria-label="Changes" className="mt-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-[13px] leading-relaxed text-black">
          <h3 className="font-semibold">Draft, not published yet</h3>
          {changes.length > 0 && <ul className="mt-2 list-disc space-y-1.5 pl-4">{changes.map((l, i) => <li key={i} className="break-words">{l}</li>)}</ul>}
          <button type="button" onClick={() => { setTitle(published.title); setBody(published.body); void saved.discard(); }} className="mt-2 min-h-8 cursor-pointer font-medium underline underline-offset-2">Go back to the published text</button>
        </section>
      )}
      <input value={title} onChange={(e) => write(e.target.value, body)} maxLength={160} aria-label="Title" className="mt-4 h-12 w-full rounded-xl border border-zinc-300 px-4 text-[15px] font-semibold text-black focus:border-black focus:outline-none" />
      {preview && <ConductPreview title={title} body={body} onClose={closePreview} />}
      <textarea value={body} onChange={(e) => write(title, e.target.value)} maxLength={60000} rows={22} aria-label="Text" className="mt-3 w-full rounded-xl border border-zinc-300 px-4 py-3 text-[14px] leading-relaxed text-black focus:border-black focus:outline-none" />
      <p className="mt-2 text-[12px] text-zinc-600">Start a line with ## for a heading and with - for a point.</p>
      <p role="status" className="mt-1 text-[12px] text-zinc-600">{STATE[saved.state]}</p>
      {saved.error && <div className="mt-3"><Banner banner={{ kind: 'err', text: saved.error }} /></div>}
      {action.error && <p role="alert" className="mt-3 text-[13px] text-red-600">{action.error}</p>}
      {confirming ? (
        <div className="mt-4 rounded-2xl border border-black px-5 py-4">
          <p className="text-[14px] leading-relaxed text-black">
            {published
              ? 'Members who have already signed are not asked again, but everyone gets a notification that the text has changed. Everyone else reads and signs this text.'
              : `All ${memberCount} members, you included, must read and sign this before they can use the workspace again.`}{' '}
            Published text cannot be edited, only replaced.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setConfirming(false)} className="h-11 cursor-pointer rounded-xl border border-zinc-300 text-[14px] font-medium text-black hover:border-black">Not yet</button>
            <button type="button" disabled={action.busy} onClick={() => void action.run(async () => { if (!(await saved.flush())) throw new Error('The draft is not saved, so nothing was published.'); await publishConduct(title, body); }).then((ok) => ok && onPublished())} className="h-11 cursor-pointer rounded-xl bg-black text-[14px] font-semibold text-white hover:bg-zinc-800 disabled:opacity-50">Publish now</button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={() => setPreview(true)} className="h-11 cursor-pointer rounded-xl border border-zinc-300 px-5 text-[14px] font-medium text-black hover:border-black">See it as members will</button>
          <button type="button" disabled={unchanged} onClick={() => setConfirming(true)} className="h-11 cursor-pointer rounded-xl bg-black px-5 text-[14px] font-semibold text-white hover:bg-zinc-800 disabled:cursor-default disabled:bg-zinc-200 disabled:text-zinc-500">Publish…</button>
        </div>
      )}
    </div>
  );
};
