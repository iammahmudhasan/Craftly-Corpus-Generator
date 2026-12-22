import React, { useState } from 'react';
import { ChevronRight, Inbox, MessageSquareText } from 'lucide-react';
import { Empty, SMALL_DARK, SMALL_LIGHT } from '../../../components/formControls';
import { inboxOrder, isFinished } from '../feedback.model';
import type { ReportKind, ReportRow } from '../feedback.types';
import { KindIcon, Pill, StageBadge, reportDay } from './reportUi';

const PAGE = 50;

const Rows: React.FC<{ rows: ReportRow[]; inbox: boolean; onOpen: (id: string) => void }> = ({ rows, inbox, onOpen }) => (
  <ul className="divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200 bg-white">
    {rows.map((r) => (
      <li key={r.id}>
        <button type="button" onClick={() => onOpen(r.id)} className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-zinc-50">
          <KindIcon kind={r.kind} />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 break-words text-sm font-semibold text-black">{r.title}</span>
            <span className="mt-0.5 block truncate text-[13px] text-zinc-600">{[inbox && r.submitter_name, r.area, reportDay(r.created_at)].filter(Boolean).join(' · ')}</span>
            {(r.priority === 'high' || r.priority === 'critical') && inbox && r.kind === 'bug_report' && !isFinished(r) && <span className="mt-0.5 block text-[13px] font-medium text-red-700">Cannot work</span>}
          </span>
          <StageBadge row={r} />
          <ChevronRight className="hidden h-4 w-4 shrink-0 text-zinc-400 sm:block" aria-hidden="true" />
        </button>
      </li>
    ))}
  </ul>
);

export const ReportList: React.FC<{ rows: ReportRow[] | null; inbox: boolean; onOpen: (id: string) => void; onWrite: () => void }> = ({ rows, inbox, onOpen, onWrite }) => {
  const [kind, setKind] = useState<ReportKind | 'all'>('all');
  const [doneShown, setDoneShown] = useState(PAGE);
  if (!rows) return <p className="text-[13px] text-zinc-600">Loading…</p>;
  if (rows.length === 0) {
    return inbox ? (
      <Empty icon={Inbox} title="Nothing has come in" text="Bug reports and ideas from the whole team arrive here." />
    ) : (
      <Empty icon={MessageSquareText} title="You have not sent anything yet" text="Here you follow what happens with your bug reports and ideas.">
        <button type="button" onClick={onWrite} className={SMALL_DARK}>Write one</button>
      </Empty>
    );
  }
  const sorted = inboxOrder(rows.filter((r) => kind === 'all' || r.kind === kind));
  const open = sorted.filter((r) => !isFinished(r));
  const done = sorted.filter(isFinished);
  return (
    <div className="space-y-4">
      {inbox && (
        <div role="radiogroup" aria-label="Show" className="flex flex-wrap gap-2">
          <Pill on={kind === 'all'} onClick={() => setKind('all')}>All</Pill>
          <Pill on={kind === 'bug_report'} onClick={() => setKind('bug_report')}>Bugs</Pill>
          <Pill on={kind === 'feature_request'} onClick={() => setKind('feature_request')}>Ideas</Pill>
        </div>
      )}
      {open.length > 0 ? <Rows rows={open} inbox={inbox} onOpen={onOpen} /> : <p className="py-3 text-[13px] text-zinc-600">Nothing is waiting.</p>}
      {done.length > 0 && (
        <section aria-label="Finished">
          <h2 className="mb-3 mt-6 text-sm font-semibold text-black">Finished</h2>
          <Rows rows={done.slice(0, doneShown)} inbox={inbox} onOpen={onOpen} />
          {done.length > doneShown && <button type="button" onClick={() => setDoneShown((n) => n + PAGE)} className={`${SMALL_LIGHT} mt-3 w-full`}>Show more ({done.length - doneShown} left)</button>}
        </section>
      )}
    </div>
  );
};
