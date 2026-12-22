import React from 'react';
import { ArrowUp, Building2, CalendarDays, CalendarOff, Check, ChevronRight, Clock3, ListChecks, MessageSquareText, Pencil, UserPlus, Users, type LucideIcon } from 'lucide-react';
import type { WorkspaceSection } from '../../../../lib/workspaceNav';
import { lastDays, recentWork, type WaitingItem } from '../../today.model';
import type { WorkSectionController } from '../../workSection.controller';
import { formatDay } from '../../workSection.model';
import type { WorkNavTabId, WorkTaskRecord } from '../../workspace.types';
import { HomeHeading } from './HomeNumbers';

const LIST = 'divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200 bg-white';

const Row: React.FC<{ icon: LucideIcon; title: string; note: string; count?: number; onClick: () => void }> = ({ icon: Icon, title, note, count, onClick }) => (
  <li>
    <button type="button" onClick={onClick} className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-zinc-50">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-zinc-100 text-black"><Icon className="h-[19px] w-[19px]" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-black">{title}</span>
        {note && <span className="block truncate text-[13px] text-zinc-600">{note}</span>}
      </span>
      {count !== undefined && <span className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-red-600 px-1.5 text-[12px] font-bold tabular-nums text-white">{count > 999 ? '999+' : count}</span>}
      <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden="true" />
    </button>
  </li>
);

const WAITING_ICONS: Record<WaitingItem['id'], LucideIcon> = { signups: UserPlus, join: Building2, tasks: ListChecks, leaves: CalendarOff, unplaced: Users, feedback: MessageSquareText };

export const WaitingForYou: React.FC<{ items: WaitingItem[]; onOpen: (section: WorkspaceSection, tab?: WorkNavTabId) => void }> = ({ items, onOpen }) => (
  <section>
    <HomeHeading title="Waiting for you" />
    {items.length === 0 ? (
      <p className="flex items-center gap-2 text-[13px] text-zinc-600"><Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />Nothing. You are up to date.</p>
    ) : (
      <ul className={LIST}>{items.map((i) => <Row key={i.id} icon={WAITING_ICONS[i.id]} title={i.title} note={i.note} count={i.count} onClick={() => onOpen(i.section, i.tab)} />)}</ul>
    )}
  </section>
);

const TASK_ICONS: Record<WorkTaskRecord['status'], LucideIcon> = { submitted: Clock3, in_review: Clock3, needs_revision: Pencil, accepted: Check };

export const YourWork: React.FC<{ tasks: WorkTaskRecord[]; onOpen: (tab: WorkNavTabId) => void }> = ({ tasks, onOpen }) => (
  <section>
    <HomeHeading title="Your work" />
    <ul className={LIST}>
      {tasks.length === 0 ? (
        <Row icon={ArrowUp} title="Submit your first work" note="Say what you finished, and add files" onClick={() => onOpen('submit')} />
      ) : (
        recentWork(tasks).map((t) => <Row key={t.id} icon={TASK_ICONS[t.status]} title={t.title} note={t.note} onClick={() => onOpen('my-work')} />)
      )}
    </ul>
  </section>
);

const ACTION = 'flex min-h-[92px] cursor-pointer flex-col items-start justify-between rounded-2xl p-3.5 text-left text-sm font-semibold transition-colors';

export const QuickActions: React.FC<{ onOpen: (tab: WorkNavTabId) => void }> = ({ onOpen }) => (
  <div className="grid grid-cols-2 gap-2">
    <button type="button" onClick={() => onOpen('submit')} className={`${ACTION} bg-[#09090B] text-white hover:bg-zinc-800`}><ArrowUp className="h-5 w-5" aria-hidden="true" />Submit work</button>
    <button type="button" onClick={() => onOpen('leave')} className={`${ACTION} bg-zinc-100 text-black hover:bg-zinc-200`}><CalendarDays className="h-5 w-5" aria-hidden="true" />Ask for leave</button>
  </div>
);

/** Two weeks at a glance. A day counts when it was marked or something was uploaded or submitted. */
export const LastDays: React.FC<{ ctrl: WorkSectionController }> = ({ ctrl }) => {
  const active = new Set(ctrl.unified.attendanceHistoryEntries.map((e) => e.dateKey));
  const days = lastDays(ctrl.todayKey, 14);
  const count = days.filter((d) => active.has(d)).length;
  return (
    <section>
      <HomeHeading title="Your last 14 days" note={`${count} ${count === 1 ? 'day' : 'days'} active`} />
      <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-center text-[11px] text-zinc-600" aria-hidden="true">
        {days.slice(0, 7).map((d) => <span key={d}>{formatDay(d, { weekday: 'short' })}</span>)}
      </div>
      <ol className="grid grid-cols-7 gap-1.5">
        {days.map((d) => (
          <li
            key={d}
            aria-label={`${formatDay(d)}${active.has(d) ? ', active' : ''}`}
            className={`grid h-[38px] place-items-center rounded-[10px] text-[13px] font-semibold tabular-nums ${active.has(d) ? 'bg-[#09090B] text-white' : d === ctrl.todayKey ? 'border-[1.5px] border-black text-black' : 'bg-zinc-100 text-zinc-600'}`}
          >
            {Number(d.slice(8))}
          </li>
        ))}
      </ol>
    </section>
  );
};
