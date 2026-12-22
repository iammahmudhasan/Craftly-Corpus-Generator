import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy } from 'lucide-react';
import { Banner, SMALL_LIGHT, TEXT_BUTTON } from '../../../components/formControls';
import { useAction } from '../../people';
import { isFinished, priorityLabel, taskText } from '../feedback.model';
import { deleteReport, openReport } from '../feedback.service';
import type { OpenedReport, ReportRow, ReportSection } from '../feedback.types';
import { DecidePanel } from './DecidePanel';
import { KindIcon, StageBadge, reportDay } from './reportUi';

const Sections: React.FC<{ list: ReportSection[] }> = ({ list }) =>
  list.map((s) => (
    <section key={s.label}>
      <h2 className="text-[13px] font-semibold text-zinc-600">{s.label}</h2>
      <p className="mt-1 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-black">{s.text}</p>
    </section>
  ));

export const ReportPage: React.FC<{ row: ReportRow; canDecide: boolean; isOwn: boolean; onBack: () => void; onChanged: () => Promise<void> }> = ({ row, canDecide, isOwn, onBack, onChanged }) => {
  const [opened, setOpened] = useState<OpenedReport | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState(false);
  const action = useAction();
  const fixed = row.status === 'resolved';

  useEffect(() => {
    if (fixed) return;
    let live = true;
    openReport(row.id).then((o) => live && setOpened(o), (err: Error) => live && setLoadError(err.message));
    return () => {
      live = false;
    };
  }, [row.id, fixed]);

  const copy = () =>
    void action.run(async () => {
      await navigator.clipboard.writeText(taskText(row, opened!));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    });
  const remove = async () => {
    if (!(await action.run(() => deleteReport(row.id)))) return;
    onBack();
    await onChanged();
  };

  return (
    <>
      <button type="button" onClick={onBack} className="-ml-2 mb-2 flex h-10 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-zinc-700 hover:text-black">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All reports
      </button>
      <header className="flex items-start gap-4">
        <KindIcon kind={row.kind} />
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-[20px] font-bold leading-snug tracking-tight text-black sm:text-[24px]">{row.title}</h1>
          <p className="mt-1 text-[13px] text-zinc-600">{[isOwn ? 'You' : row.submitter_name, row.area, reportDay(row.created_at), !fixed && priorityLabel(row)].filter(Boolean).join(' · ')}</p>
          <div className="mt-2 flex"><StageBadge row={row} /></div>
        </div>
      </header>

      <div className="mt-6 space-y-5">
        {(action.error ?? loadError) && <Banner banner={{ kind: 'err', text: (action.error ?? loadError)! }} />}
        {row.admin_note && (
          <div className="rounded-2xl bg-zinc-100 px-4 py-3 sm:px-5">
            <p className="text-[13px] font-semibold text-zinc-600">Answer</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-black">{row.admin_note}</p>
          </div>
        )}
        {fixed ? (
          <p className="text-[15px] leading-relaxed text-zinc-700">This is finished. The text and the screenshots were deleted, only the name is kept.</p>
        ) : !opened ? (
          !loadError && <p className="text-[13px] text-zinc-600">Loading…</p>
        ) : (
          <>
            {opened.report ? <Sections list={opened.report.sections} /> : <p className="text-[13px] text-zinc-600">No details were written.</p>}
            {opened.shots.length > 0 && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {opened.shots.map((url, i) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100 hover:border-black">
                    <img src={url} alt={`Screenshot ${i + 1}`} className="h-full w-full object-cover object-top" />
                  </a>
                ))}
              </div>
            )}
            {opened.report && opened.report.context.length > 0 && (
              <details className="rounded-2xl border border-zinc-200 px-4 py-3 sm:px-5">
                <summary className="cursor-pointer text-[13px] font-semibold text-black">Device and page</summary>
                <div className="mt-3 space-y-4 [&_p]:text-[13px]"><Sections list={opened.report.context} /></div>
              </details>
            )}
            {canDecide && (
              <button type="button" onClick={copy} className={SMALL_LIGHT}>
                {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                {copied ? 'Copied' : 'Copy for whoever fixes it'}
              </button>
            )}
          </>
        )}

        {canDecide && !fixed && <DecidePanel row={row} onChanged={onChanged} />}

        {(canDecide || (isOwn && row.status === 'open')) && (
          <div className="flex flex-wrap items-center gap-x-4 border-t border-zinc-200 pt-3">
            {removing ? (
              <>
                <button type="button" disabled={action.busy} onClick={() => void remove()} className={`${TEXT_BUTTON} !text-red-700`}>Delete for good, name included</button>
                <button type="button" onClick={() => setRemoving(false)} className={TEXT_BUTTON}>Keep</button>
              </>
            ) : (
              <button type="button" onClick={() => setRemoving(true)} className={TEXT_BUTTON}>{isFinished(row) ? 'Delete from the list' : 'Delete'}</button>
            )}
          </div>
        )}
      </div>
    </>
  );
};
