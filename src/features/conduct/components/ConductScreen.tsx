import React, { useMemo, useRef } from 'react';
import { List, PenLine, X } from 'lucide-react';
import { conductParts, lastChanged, readingMinutes } from '../conduct.model';
import { SIGN_ID, useReading } from '../conduct.reading';
import type { ConductStatus } from '../conduct.types';
import { ConductContents } from './ConductContents';
import { ConductDocument } from './ConductDocument';
import { ConductPattern } from './ConductPattern';
import { ConductSignForm } from './ConductSignForm';

interface ConductScreenProps {
  userId: string;
  status: ConductStatus;
  onSigned: () => void | Promise<void>;
  /** Signs out, or closes the preview. */
  onLeave: () => void;
  preview?: boolean;
}

const Brand: React.FC = () => (
  <p className="flex items-baseline gap-2.5">
    <span data-wordmark className="font-pacifico text-[26px] leading-none text-black">Craftly</span>
    <span className="text-[13px] font-medium text-zinc-600">Workspace</span>
  </p>
);

/** Stands before the workspace until the member has read and signed the Code of Conduct, once. */
export const ConductScreen: React.FC<ConductScreenProps> = ({ userId, status, onSigned, onLeave, preview = false }) => {
  const body = status.body ?? '';
  const { intro, parts } = useMemo(() => conductParts(body), [body]);
  const ids = useMemo(() => parts.map((p) => p.id), [parts]);
  const { scroller, bar, active, goTo } = useReading(ids);
  const sheet = useRef<HTMLDialogElement | null>(null);
  const leaveLabel = preview ? 'Close preview' : 'Sign out';
  const facts = [
    status.published_at ? lastChanged(status.published_at) : null,
    `${readingMinutes(body)} min read`,
  ].filter(Boolean).join(' · ');
  const task = 'Read this, write your name, and sign. The workspace opens right after.';
  const current = active === SIGN_ID ? 'Your signature' : parts.find((p) => p.id === active)?.title ?? 'Contents';

  return (
    <div className="fixed inset-0 z-[70] flex bg-white">
      <aside className="relative hidden w-[360px] shrink-0 flex-col overflow-hidden border-r border-zinc-200 bg-zinc-50 px-7 pb-6 pt-9 lg:flex xl:w-[420px]">
        <ConductPattern className="inset-x-0 top-16 h-44 w-full" />
        <div className="relative px-3">
          <Brand />
          <p className="mt-48 text-[13px] text-zinc-600">{facts}</p>
          <p className="mt-2 text-[14px] leading-relaxed text-black">{task}</p>
        </div>
        <div className="mt-7 min-h-0 flex-1 overflow-y-auto"><ConductContents parts={parts} active={active} onPick={goTo} /></div>
        <button type="button" onClick={onLeave} className="mt-4 h-11 cursor-pointer self-start px-3 text-[14px] text-zinc-600 hover:text-black">{leaveLabel}</button>
      </aside>

      <div ref={scroller} className="max-lg:no-scrollbar relative min-w-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="sticky top-0 z-10 h-0"><span ref={bar} className="block h-[3px] origin-left scale-x-0 bg-black" aria-hidden="true" /></div>
        <header className="relative overflow-hidden border-b border-zinc-200 bg-zinc-50 px-5 pb-9 pt-7 lg:border-0 lg:bg-white lg:px-16 lg:pb-12 lg:pt-20 xl:px-24">
          <ConductPattern className="inset-x-0 top-16 h-48 w-full lg:hidden" />
          <div className="relative mx-auto max-w-[720px]">
            <div className="lg:hidden">
              <div className="flex items-center justify-between gap-4">
                <Brand />
                <button type="button" onClick={onLeave} className="-mr-2 h-11 cursor-pointer px-2 text-[14px] text-zinc-700 hover:text-black">{leaveLabel}</button>
              </div>
            </div>
            <h1 className="mt-52 break-words text-[38px] font-bold leading-[1.05] text-black lg:mt-0 lg:text-[60px]">{status.title}</h1>
            <p className="mt-5 text-[15px] leading-relaxed text-black lg:hidden">{task}</p>
            <p className="mt-3 text-[13px] text-zinc-600 lg:hidden">{facts}</p>
          </div>
        </header>
        <main className="px-5 pb-28 pt-10 lg:px-16 lg:pb-24 lg:pt-0 xl:px-24">
          <div className="mx-auto max-w-[720px]">
            <ConductDocument intro={intro} parts={parts} />
            <ConductSignForm userId={userId} status={status} onSigned={onSigned} preview={preview} />
          </div>
        </main>
      </div>

      {active !== SIGN_ID && (
        <div className="fixed inset-x-0 bottom-0 z-10 flex gap-2 border-t border-zinc-200 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 lg:hidden">
          <button type="button" onClick={() => sheet.current?.showModal()} aria-haspopup="dialog" aria-label={`Contents. Now at: ${current}`} className="flex h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl bg-zinc-100 px-4 text-[14px] font-medium text-black">
            <List className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{current}</span>
          </button>
          <button type="button" onClick={() => goTo(SIGN_ID)} className="flex h-12 shrink-0 cursor-pointer items-center gap-2 rounded-xl bg-black px-6 text-[14px] font-semibold text-white">
            <PenLine className="h-4 w-4" aria-hidden="true" />
            Sign
          </button>
        </div>
      )}

      <dialog ref={sheet} aria-label="Contents" onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()} className="m-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-3xl bg-white p-0 backdrop:bg-shade/50">
        <div className="px-4 pb-8 pt-4">
          <div className="mb-2 flex items-center justify-between pl-3">
            <h2 className="text-[20px] font-bold text-black">Contents</h2>
            <button type="button" onClick={() => sheet.current?.close()} aria-label="Close contents" className="flex h-11 w-11 cursor-pointer items-center justify-center text-zinc-600 hover:text-black"><X className="h-5 w-5" /></button>
          </div>
          <ConductContents
            parts={parts}
            active={active}
            onPick={(id) => {
              sheet.current?.close();
              goTo(id);
            }}
          />
        </div>
      </dialog>
    </div>
  );
};
