import React from 'react';
import { Loader2 } from 'lucide-react';
import { REVIEW_CHECKLIST, VERDICTS } from '../../tasksAdmin.constants';
import type { CodingTaskVerdict, ReviewChecklist } from '../../tasksAdmin.types';

interface TaskReviewFormProps {
  checklist: ReviewChecklist;
  onAnswer: (key: string, value: boolean) => void;
  verdict: CodingTaskVerdict | null;
  onVerdict: (v: CodingTaskVerdict) => void;
  note: string;
  onNote: (v: string) => void;
  saving: boolean;
  saveError: string | null;
  disabledReason: string | null;
  onSave: (next: boolean) => void;
  hasNext: boolean;
}

const choice = (on: boolean, tone: string) =>
  `h-7 w-11 rounded-md text-[11.5px] font-semibold cursor-pointer border ${on ? tone : 'border-zinc-200 bg-white text-zinc-500 hover:border-zinc-400'}`;

export const TaskReviewForm: React.FC<TaskReviewFormProps> = (p) => (
  <div className="rounded-2xl border border-zinc-200 bg-white">
    <div className="border-b border-zinc-100 px-4 py-3">
      <h3 className="text-[14px] font-semibold text-black">Your review</h3>
      <p className="text-[12px] text-zinc-500">Answer each question; the verdict follows your answers and you can change it.</p>
    </div>
    <ul className="divide-y divide-zinc-100">
      {REVIEW_CHECKLIST.map((c) => (
        <li key={c.key} className="flex items-start gap-3 px-4 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-black">{c.label}</p>
            <p className="text-[11.5px] leading-snug text-zinc-500">{c.hint}</p>
          </div>
          <div className="flex shrink-0 gap-1">
            <button type="button" onClick={() => p.onAnswer(c.key, true)} className={choice(p.checklist[c.key] === true, 'border-emerald-600 bg-emerald-600 text-white')}>
              Yes
            </button>
            <button type="button" onClick={() => p.onAnswer(c.key, false)} className={choice(p.checklist[c.key] === false, 'border-rose-600 bg-rose-600 text-white')}>
              No
            </button>
          </div>
        </li>
      ))}
    </ul>
    <div className="space-y-3 border-t border-zinc-100 px-4 py-3">
      <div className="grid grid-cols-3 gap-1.5">
        {VERDICTS.map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => p.onVerdict(v.id)}
            className={`h-9 rounded-lg text-[12.5px] font-semibold cursor-pointer ${
              p.verdict === v.id ? v.tone : 'border border-zinc-200 bg-white text-zinc-600 hover:border-black'
            }`}
          >
            {v.label}
          </button>
        ))}
      </div>
      <label className="block">
        <span className="mb-1 block text-[12px] font-medium text-zinc-700">
          Note for the contributor {p.verdict && p.verdict !== 'approved' ? '(required)' : '(optional)'}
        </span>
        <textarea
          value={p.note}
          onChange={(e) => p.onNote(e.target.value)}
          rows={4}
          maxLength={2000}
          placeholder="What to change, in plain words."
          className="w-full rounded-lg border border-zinc-300 bg-[#FAFAFA] px-3 py-2 text-[12.5px] text-black focus:border-black focus:outline-none"
        />
      </label>
      {(p.saveError || p.disabledReason) && <p className="text-[12px] text-rose-700">{p.saveError ?? p.disabledReason}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          disabled={p.saving || !!p.disabledReason}
          onClick={() => p.onSave(false)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-300 px-3.5 text-[12.5px] font-semibold text-black hover:border-black disabled:opacity-50 cursor-pointer"
        >
          Save
        </button>
        {p.hasNext && (
          <button
            type="button"
            disabled={p.saving || !!p.disabledReason}
            onClick={() => p.onSave(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-black px-3.5 text-[12.5px] font-semibold text-white hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
          >
            {p.saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save &amp; next
          </button>
        )}
      </div>
    </div>
  </div>
);
