import React, { useState } from 'react';
import { Inbox, List, PenLine } from 'lucide-react';
import { Banner, SegmentTabs, TEXT_BUTTON, type SegmentTab } from '../../../components/formControls';
import { useDraft, useReports } from '../feedback.controller';
import { isFinished } from '../feedback.model';
import { ReportForm } from './ReportForm';
import { ReportList } from './ReportList';
import { ReportPage } from './ReportPage';

type Tab = 'write' | 'mine' | 'inbox';

/** Bug reports and ideas: writing one, following the own ones, and the inbox of the people who run the workspace. */
export const FeedbackSection: React.FC<{ userId: string; canDecide: boolean }> = ({ userId, canDecide }) => {
  const { rows, error, reload } = useReports();
  const [tab, setTab] = useState<Tab>(canDecide ? 'inbox' : 'write');
  const [openId, setOpenId] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const draft = useDraft(reload);

  const waiting = canDecide ? (rows ?? []).filter((r) => !isFinished(r)).length : 0;
  const tabs: SegmentTab<Tab>[] = [
    ...(canDecide ? [{ id: 'inbox' as const, label: 'Inbox', icon: Inbox, count: waiting }] : []),
    { id: 'write', label: 'Write', icon: PenLine },
    { id: 'mine', label: 'My reports', icon: List },
  ];
  const go = (next: Tab) => {
    setTab(next);
    setSent(false);
  };
  const show = (id: string | null) => {
    setOpenId(id);
    window.scrollTo(0, 0);
  };
  const send = async () => {
    if (await draft.send()) {
      setSent(true);
      window.scrollTo(0, 0);
    }
  };

  const open = rows?.find((r) => r.id === openId);
  if (open) {
    return (
      <div className="mx-auto min-w-0 max-w-[760px]">
        <ReportPage key={open.id} row={open} canDecide={canDecide} isOwn={open.submitted_by === userId} onBack={() => show(null)} onChanged={reload} />
      </div>
    );
  }
  return (
    <div className="mx-auto min-w-0 max-w-[760px]">
      <header>
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-black sm:text-[30px]">Feedback</h1>
        <p className="mt-1 text-sm text-zinc-600">Tell us what is broken, or what the workspace should have.</p>
      </header>
      <div className="mt-5"><SegmentTabs name="feedback" label="Feedback" tabs={tabs} active={tab} onSelect={go} /></div>
      <div id="feedback-panel" role="tabpanel" aria-labelledby={`feedback-tab-${tab}`} className="mt-5 space-y-4">
        {error && <Banner banner={{ kind: 'err', text: error }} />}
        {tab === 'write' ? (
          <>
            {sent && (
              <Banner banner={{ kind: 'ok', text: 'Sent, thank you. You get a notification when something happens with it.' }}>
                <button type="button" onClick={() => go('mine')} className={TEXT_BUTTON}>See my reports</button>
              </Banner>
            )}
            <ReportForm draft={draft} onSend={() => void send()} onEdit={() => setSent(false)} />
          </>
        ) : (
          <ReportList key={tab} rows={rows && (tab === 'mine' ? rows.filter((r) => r.submitted_by === userId) : rows)} inbox={tab === 'inbox'} onOpen={show} onWrite={() => go('write')} />
        )}
      </div>
    </div>
  );
};
