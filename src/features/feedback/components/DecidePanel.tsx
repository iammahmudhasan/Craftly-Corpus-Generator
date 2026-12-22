import React, { useState } from 'react';
import { Banner, FIELD, SMALL_DARK, SMALL_LIGHT } from '../../../components/formControls';
import { useAction } from '../../people';
import { stageOf } from '../feedback.model';
import { decideReport } from '../feedback.service';
import type { ReportRow, ReportStatus } from '../feedback.types';

/** Where a report goes next. Fixing deletes its content, so that takes a second tap. */
export const DecidePanel: React.FC<{ row: ReportRow; onChanged: () => Promise<void> }> = ({ row, onChanged }) => {
  const [ending, setEnding] = useState<'resolved' | 'closed' | null>(null);
  const [note, setNote] = useState('');
  const action = useAction();
  const bug = row.kind === 'bug_report';
  const stage = stageOf(row);
  const decide = async (status: ReportStatus, text: string) => {
    if (!(await action.run(() => decideReport(row.id, status, text)))) return;
    setEnding(null);
    setNote('');
    await onChanged();
  };

  return (
    <section aria-label="Decide" className="rounded-2xl border border-zinc-300 bg-white p-4 sm:p-5">
      {action.error && <div className="mb-3"><Banner banner={{ kind: 'err', text: action.error }} /></div>}
      {ending ? (
        <>
          <p className="text-sm font-semibold text-black">{ending === 'closed' ? (bug ? 'Close without fixing' : 'Not now') : bug ? 'Is it fixed?' : 'Is it in the workspace?'}</p>
          <p className="mt-1 text-[13px] leading-relaxed text-zinc-600">
            {ending === 'closed' ? 'The report stays as it is, and you can take it up again.' : 'The text and the screenshots are deleted for good. Only the name stays in the list.'} {row.submitter_name} gets a notification.
          </p>
          <textarea rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} aria-label="Answer" placeholder={ending === 'closed' ? 'Why (optional)' : 'What changed (optional)'} className={`${FIELD} mt-3 resize-y py-3 leading-relaxed`} />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={action.busy} onClick={() => void decide(ending, note)} className={SMALL_DARK}>{action.busy ? 'Saving…' : ending === 'closed' ? (bug ? 'Close report' : 'Say not now') : bug ? 'Fixed, delete the details' : 'Added, delete the details'}</button>
            <button type="button" disabled={action.busy} onClick={() => setEnding(null)} className={SMALL_LIGHT}>Back</button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          {stage !== 'working' && (
            <button type="button" disabled={action.busy} onClick={() => void decide('in_progress', '')} className={stage === 'new' ? SMALL_DARK : SMALL_LIGHT}>{stage === 'declined' ? 'Take it up again' : bug ? 'Start fixing' : 'Start building'}</button>
          )}
          {stage !== 'declined' && (
            <>
              <button type="button" onClick={() => setEnding('resolved')} className={stage === 'working' ? SMALL_DARK : SMALL_LIGHT}>{bug ? 'It is fixed' : 'It is added'}</button>
              <button type="button" onClick={() => setEnding('closed')} className={SMALL_LIGHT}>{bug ? 'Will not fix' : 'Not now'}</button>
            </>
          )}
        </div>
      )}
    </section>
  );
};
