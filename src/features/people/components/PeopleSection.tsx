import React, { useCallback, useState } from 'react';
import { useOrgChart, usePeople } from '../people.controller';
import type { MemberRow } from '../people.types';
import { ConductEditor } from './ConductEditor';
import { MemberDialog } from './MemberDialog';
import { NewPeoplePane } from './NewPeoplePane';
import { PeopleDirectory } from './PeopleDirectory';
import { SignaturesPane } from './SignaturesPane';
import { StructurePane } from './StructurePane';

type Tab = 'new' | 'people' | 'structure' | 'signatures' | 'conduct';
const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'people', label: 'Everyone' },
  { id: 'structure', label: 'Structure' },
  { id: 'signatures', label: 'Signatures' },
  { id: 'conduct', label: 'Code of Conduct' },
];

/** People: the structure for every member; the people database and the Code of Conduct for the Chairman and the CEOs. */
export const PeopleSection: React.FC<{ userId: string | null; signups: { count: number; marker: string } }> = ({ userId, signups }) => {
  const { chart, error, reload } = useOrgChart();
  const canManage = Boolean(chart?.can_manage);
  const people = usePeople(canManage);
  const unplaced = usePeople(canManage, 'waiting');
  const [tab, setTab] = useState<Tab>('new');
  const [open, setOpen] = useState<MemberRow | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const shown: Tab = canManage ? tab : 'structure';
  const newCount = signups.count + (unplaced.page?.total ?? 0);
  const refresh = async () => {
    await Promise.all([reload(), people.reload(), unplaced.reload()]);
  };
  const onDecided = () => {
    void people.reload();
    void unplaced.reload();
  };
  return (
    <div className="mx-auto w-full max-w-[880px] min-w-0">
      <h1 className="text-2xl font-bold tracking-tight text-black sm:text-[28px]">People</h1>
      <p className="mt-1 text-[13px] text-zinc-600">{canManage ? 'Everyone who joined, and the position each one holds.' : 'Who holds which position at Craftly.'}</p>
      {canManage && (
        <div role="tablist" aria-label="People" className="mt-5 flex gap-5 overflow-x-auto border-b border-zinc-200">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={shown === t.id} onClick={() => setTab(t.id)} className={`-mb-px cursor-pointer whitespace-nowrap border-b-2 pb-2.5 text-[14px] font-medium ${shown === t.id ? 'border-black text-black' : 'border-transparent text-zinc-600 hover:text-black'}`}>
              {t.label}
              {t.id === 'new' && newCount > 0 && <span className="ml-1.5 tabular-nums text-zinc-600">{newCount}</span>}
            </button>
          ))}
        </div>
      )}
      <div className="mt-6">
        {error && !chart && <p role="alert" className="text-[13px] text-red-600">{error}</p>}
        {!chart && !error && <p className="text-[13px] text-zinc-600">Loading…</p>}
        {chart && shown === 'new' && <NewPeoplePane signupsMarker={signups.marker} unplaced={unplaced} onOpen={setOpen} onDecided={onDecided} />}
        {chart && shown === 'people' && <PeopleDirectory people={people} onOpen={setOpen} />}
        {chart && shown === 'structure' && <StructurePane chart={chart} onChanged={() => void reload()} />}
        {chart && shown === 'signatures' && <SignaturesPane onOpen={setOpen} />}
        {chart && shown === 'conduct' && people.page && (
          <ConductEditor key={people.page.conduct?.version ?? 0} published={people.page.conduct} memberCount={people.page.counts.all} onPublished={() => window.location.reload()} />
        )}
      </div>
      {chart && open && <MemberDialog key={open.id} member={open} chart={chart} isSelf={open.id === userId} recordFirst={shown === 'signatures'} onClose={close} onChanged={refresh} />}
    </div>
  );
};
