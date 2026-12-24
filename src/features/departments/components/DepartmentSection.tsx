import React, { useCallback, useState } from 'react';
import { MemberDialog, fetchOrgPerson, useOrgChart, type MemberRow, type OrgBranch, type PositionArea } from '../../people';
import { Banner } from '../../../components/formControls';
import { PositionHandbook } from '../../handbooks';
import { useDepartmentOverview } from '../departments.controller';
import { firstView, unitLabel } from '../departments.model';
import type { JoinRequest, UnitKey, UnitMember } from '../departments.types';
import { AddPeopleDialog } from './AddPeopleDialog';
import { JoinDepartment } from './JoinDepartment';
import { PlaceDialog, StaffPosition } from './LeadPosition';
import { ActivitySummary, MemberSheet } from './MemberSheet';
import { OverviewPane } from './OverviewPane';
import { UnitPage } from './UnitPage';

interface OpenRecord {
  member: MemberRow;
  startArea?: PositionArea;
  startIntern?: boolean;
  startBranch?: OrgBranch | null;
  shown?: UnitMember;
}

/** Department: all of them for the CEOs, the own one for a member, and the choice for somebody without one. */
export const DepartmentSection: React.FC<{ userId: string; onOpenPeople: () => void }> = ({ userId, onOpenPeople }) => {
  const { data: overview, error, reload } = useDepartmentOverview();
  const { chart, reload: reloadChart } = useOrgChart();
  const [chosen, setChosen] = useState<'all' | 'join' | 'intern' | UnitKey | null>(null);
  const [adding, setAdding] = useState<{ area?: PositionArea } | null>(null);
  const [record, setRecord] = useState<OpenRecord | null>(null);
  const [sheet, setSheet] = useState<UnitMember | null>(null);
  const [placing, setPlacing] = useState<JoinRequest | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const closeRecord = useCallback(() => setRecord(null), []);
  const closeSheet = useCallback(() => setSheet(null), []);
  const closePlacing = useCallback(() => setPlacing(null), []);
  const closeAdding = useCallback(() => setAdding(null), []);

  if (!overview) {
    return <div className="mx-auto max-w-[1040px]">{error ? <Banner banner={{ kind: 'err', text: error }} /> : <p className="text-[13px] text-zinc-600">Loading…</p>}</div>;
  }

  const view = chosen ?? firstView(overview);
  const unit = overview.units.find((u) => u.key === view);
  const go = (next: typeof chosen) => {
    setChosen(next);
    setOpenError(null);
    window.scrollTo(0, 0);
  };
  const openRecord = async (id: string, extra: Omit<OpenRecord, 'member'> = {}) => {
    setOpenError(null);
    try {
      const member = await fetchOrgPerson(id);
      if (member) setRecord({ member, ...extra });
    } catch (err) {
      setOpenError(err instanceof Error ? err.message : String(err));
    }
  };
  // A CEO works in the full record; a chief or head only gives a position of their department.
  const place = (r: JoinRequest) => {
    if (overview.can_manage) void openRecord(r.requester_id, { startArea: r.to_department, startIntern: r.as_intern, startBranch: r.branch });
    else setPlacing(r);
  };
  const refresh = async () => {
    await Promise.all([reload(), reloadChart()]);
    setVersion((v) => v + 1);
  };

  return (
    <div className="mx-auto min-w-0 max-w-[1040px]">
      {openError && <div className="mb-4"><Banner banner={{ kind: 'err', text: openError }} /></div>}
      {unit && !overview.can_manage && overview.intern_unit && overview.intern_unit !== overview.my_unit && (
        <div role="group" aria-label="Your departments" className="mb-6 flex flex-wrap gap-2">
          {[overview.my_unit, overview.intern_unit].map((key) => key && (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => go(key)} className={`h-10 cursor-pointer rounded-full border px-4 text-[13px] font-medium ${view === key ? 'border-black bg-black text-white' : 'border-zinc-300 bg-white text-zinc-700 hover:border-black'}`}>
              {unitLabel(key)}{key === overview.intern_unit && ', intern'}
            </button>
          ))}
        </div>
      )}
      {unit ? (
        <UnitPage
          key={unit.key}
          unit={unit}
          overview={overview}
          userId={userId}
          version={version}
          onBack={overview.can_manage ? () => go('all') : undefined}
          onAdd={() => setAdding({ area: unit.key })}
          onOpenMember={(m) => (overview.can_manage ? void openRecord(m.id, { shown: m }) : setSheet(m))}
          onPlace={place}
          onMove={() => go('join')}
          onIntern={() => go('intern')}
          onChanged={() => void reload()}
        />
      ) : view === 'all' ? (
        <OverviewPane
          overview={overview}
          onOpen={go}
          onPlace={place}
          onAdd={() => setAdding({})}
          onOpenPeople={onOpenPeople}
          onChanged={() => void reload()}
        />
      ) : (
        <>
          <JoinDepartment overview={overview} asIntern={view === 'intern'} onBack={overview.my_unit ? () => go(overview.my_unit) : undefined} onChanged={reload} />
          {!overview.my_unit && <div className="mt-10"><PositionHandbook department={null} userId={userId} seesAll={false} leads={null} /></div>}
        </>
      )}

      {adding && <AddPeopleDialog area={adding.area} onClose={record ? undefined : closeAdding} onPick={(m) => setRecord({ member: m, startArea: adding.area })} version={version} />}
      {sheet && (
        <MemberSheet member={sheet} userId={userId} onClose={closeSheet}>
          {sheet.place && unit && chart && (
            <StaffPosition
              member={sheet}
              place={sheet.place}
              unit={unit.key}
              chart={chart}
              onChanged={async () => {
                await refresh();
                closeSheet();
              }}
            />
          )}
        </MemberSheet>
      )}
      {placing && chart && <PlaceDialog request={placing} chart={chart} onClose={closePlacing} onPlaced={refresh} />}
      {record && chart && (
        <MemberDialog
          key={record.member.id}
          member={record.member}
          chart={chart}
          isSelf={record.member.id === userId}
          startArea={record.startArea}
          startIntern={record.startIntern}
          startBranch={record.startBranch}
          summary={record.shown?.activity && <div className="px-5 pb-5 sm:px-6"><ActivitySummary activity={record.shown.activity} /></div>}
          onClose={closeRecord}
          onChanged={refresh}
        />
      )}
    </div>
  );
};
