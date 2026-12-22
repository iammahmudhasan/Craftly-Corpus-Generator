import React from 'react';
import { FIELD, PRIMARY } from '../../../components/formControls';
import { AREAS, FORMS } from '../feedback.constants';
import type { DraftController } from '../feedback.controller';
import { draftProblem } from '../feedback.model';
import type { ReportKind } from '../feedback.types';
import { KindIcon, Pill } from './reportUi';
import { ShotPicker } from './ShotPicker';

const KINDS: { id: ReportKind; label: string; text: string }[] = [
  { id: 'bug_report', label: 'Something is broken', text: 'Report a bug' },
  { id: 'feature_request', label: 'I have an idea', text: 'Ask for a feature' },
];

const Label: React.FC<{ htmlFor?: string; id?: string; optional?: boolean; children: string }> = ({ htmlFor, id, optional, children }) => {
  const text = <>{children}{optional && <span className="font-normal text-zinc-600"> (optional)</span>}</>;
  const look = 'mb-2 block text-sm font-semibold text-black';
  return htmlFor ? <label htmlFor={htmlFor} className={look}>{text}</label> : <p id={id} className={look}>{text}</p>;
};

/** The questions somebody needs answered to fix a bug or build an idea without asking back. */
export const ReportForm: React.FC<{ draft: DraftController; onSend: () => void; onEdit: () => void }> = ({ draft: ctrl, onSend, onEdit }) => {
  const { draft, setDraft } = ctrl;
  const form = FORMS[draft.kind];
  const problem = draftProblem(draft);
  const change = (values: Partial<typeof draft>) => {
    setDraft((d) => ({ ...d, ...values }));
    onEdit();
  };

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (!problem && !ctrl.sending) onSend();
      }}
      onPaste={(e) => {
        const files = Array.from(e.clipboardData.files);
        if (files.length === 0) return;
        e.preventDefault();
        void ctrl.addFiles(files);
      }}
    >
      <div role="radiogroup" aria-label="What is it?" className="grid grid-cols-2 gap-3">
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            role="radio"
            aria-checked={draft.kind === k.id}
            onClick={() => { ctrl.setKind(k.id); onEdit(); }}
            className={`flex cursor-pointer flex-col items-start gap-3 rounded-2xl border bg-white p-4 text-left transition-colors sm:flex-row sm:items-center ${draft.kind === k.id ? 'border-black ring-1 ring-black' : 'border-zinc-200 hover:border-black'}`}
          >
            <KindIcon kind={k.id} />
            <span>
              <span className="block text-[15px] font-semibold leading-snug text-black">{k.label}</span>
              <span className="block text-[13px] text-zinc-600">{k.text}</span>
            </span>
          </button>
        ))}
      </div>

      <div>
        <Label htmlFor="report-title">{form.titleLabel}</Label>
        <input id="report-title" value={draft.title} maxLength={160} onChange={(e) => change({ title: e.target.value })} placeholder={form.titleExample} className={`${FIELD} h-12`} />
      </div>
      <div>
        <Label id="report-area">Where in the workspace?</Label>
        <div role="radiogroup" aria-labelledby="report-area" className="flex flex-wrap gap-2">
          {AREAS.map((a) => <Pill key={a} on={draft.area === a} onClick={() => change({ area: a })}>{a}</Pill>)}
        </div>
      </div>
      {form.questions.map((q) => (
        <div key={q.key}>
          <Label htmlFor={`report-${q.key}`} optional={!q.required}>{q.label}</Label>
          <textarea
            id={`report-${q.key}`}
            rows={q.rows}
            maxLength={4000}
            value={draft.answers[q.key] ?? ''}
            onChange={(e) => change({ answers: { ...draft.answers, [q.key]: e.target.value } })}
            placeholder={q.placeholder}
            className={`${FIELD} resize-y py-3 leading-relaxed`}
          />
        </div>
      ))}
      <div>
        <Label id="report-priority">{form.priorityLabel}</Label>
        <div role="radiogroup" aria-labelledby="report-priority" className="flex flex-wrap gap-2">
          {form.priorities.map((p) => <Pill key={p.id} on={draft.priority === p.id} onClick={() => change({ priority: p.id })}>{p.label}</Pill>)}
        </div>
      </div>
      <div>
        <Label optional>Screenshots</Label>
        <ShotPicker shots={ctrl.shots} disabled={ctrl.sending} onAdd={(files) => { onEdit(); void ctrl.addFiles(files); }} onRemove={ctrl.removeShot} />
      </div>

      <div>
        {ctrl.error && <p role="alert" className="mb-3 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700">{ctrl.error}</p>}
        <button type="submit" disabled={ctrl.sending || problem !== null} className={PRIMARY}>{ctrl.sending ? 'Sending…' : form.send}</button>
        <p className="mt-3 text-[13px] leading-relaxed text-zinc-600">
          {problem ?? (draft.kind === 'bug_report' ? 'Your browser, screen size and the last errors of this page go along.' : 'Your browser and screen size go along.')} Only you and the people who run the workspace can read it.
        </p>
      </div>
    </form>
  );
};
