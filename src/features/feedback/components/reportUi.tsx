import React from 'react';
import { Bug, Lightbulb } from 'lucide-react';
import { stageLabel, stageOf } from '../feedback.model';
import type { ReportKind, ReportRow } from '../feedback.types';

export const KindIcon: React.FC<{ kind: ReportKind }> = ({ kind }) => {
  const Icon = kind === 'bug_report' ? Bug : Lightbulb;
  return (
    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-zinc-100 text-black"><Icon className="h-5 w-5" aria-hidden="true" /></span>
  );
};

const TONES = { new: 'bg-zinc-100 text-zinc-700', working: 'bg-amber-50 text-amber-800', done: 'bg-emerald-50 text-emerald-800', declined: 'bg-zinc-100 text-zinc-600' };

export const StageBadge: React.FC<{ row: ReportRow }> = ({ row }) => (
  <span className={`shrink-0 rounded-md px-2 py-1 text-[12px] font-medium leading-none ${TONES[stageOf(row)]}`}>{stageLabel(row)}</span>
);

export const reportDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** One choice of a short list, as a pill. */
export const Pill: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode }> = ({ on, onClick, children }) => (
  <button type="button" role="radio" aria-checked={on} onClick={onClick} className={`h-10 cursor-pointer rounded-full border px-4 text-[13px] font-medium transition-colors ${on ? 'border-black bg-[#09090B] text-white' : 'border-zinc-300 bg-white text-black hover:border-black'}`}>
    {children}
  </button>
);
