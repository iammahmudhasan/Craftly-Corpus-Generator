import React, { useState } from 'react';
import { ArrowLeft, BookOpen, FolderKanban, OctagonAlert, UserPlus, Users } from 'lucide-react';
import { SMALL_DARK, SegmentTabs, TEXT_BUTTON } from '../../../components/formControls';
import { SPECIAL_UNIT_ABOUT, UNIT_ABOUT } from '../departments.constants';
import { isDepartment, unitLabel } from '../departments.model';
import type { DepartmentOverview, JoinRequest, UnitMember, UnitOverview } from '../departments.types';
import { HandbookPane } from './HandbookPane';
import { ItemsPane } from './ItemsPane';
import { JoinRequests } from './JoinRequests';
import { MembersPane } from './MembersPane';
import { Leads, Stats, UnitIcon } from './unitUi';

type Tab = 'members' | 'projects' | 'blockers' | 'handbook';

interface UnitPageProps {
  unit: UnitOverview;
  overview: DepartmentOverview;
  userId: string;
  /** Goes up when somebody was placed or moved, so the list loads again. */
  version: number;
  onBack?: () => void;
  onAdd: () => void;
  onOpenMember: (member: UnitMember) => void;
  onPlace: (request: JoinRequest) => void;
  onMove: () => void;
  onIntern: () => void;
  onChanged: () => void;
}

export const UnitPage: React.FC<UnitPageProps> = ({ unit, overview, userId, version, onBack, onAdd, onOpenMember, onPlace, onMove, onIntern, onChanged }) => {
  const [tab, setTab] = useState<Tab>('members');
  const manages = overview.can_manage || overview.led_unit === unit.key;
  const key = unit.key;

  return (
    <>
      {onBack && (
        <button type="button" onClick={onBack} className="-ml-2 mb-2 flex h-10 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-zinc-700 hover:text-black">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All departments
        </button>
      )}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-4">
          <UnitIcon unit={key} />
          <div className="min-w-0">
            <h1 className="text-[22px] font-bold leading-tight tracking-tight text-black sm:text-[28px]">{unitLabel(key)}</h1>
            <p className="mt-1 text-sm text-zinc-600">{isDepartment(key) ? UNIT_ABOUT[key] : SPECIAL_UNIT_ABOUT}</p>
            <div className="mt-2"><Leads leads={unit.leads} /></div>
          </div>
        </div>
        {overview.can_manage && (
          <button type="button" onClick={onAdd} className={`${SMALL_DARK} w-full sm:w-auto`}><UserPlus className="h-4 w-4" aria-hidden="true" /> Add people</button>
        )}
      </header>

      {unit.stats && (
        <div className="mt-5">
          <Stats items={[[overview.can_manage ? 'People' : 'You lead', unit.stats.people], ['Here today', unit.stats.present], ['To review', unit.stats.waiting], ['Blocked', unit.stats.blockers]]} />
        </div>
      )}

      <JoinRequests requests={overview.requests.filter((r) => r.to_department === key)} showDecider={overview.can_manage} onPlace={onPlace} onChanged={onChanged} />

      {isDepartment(key) && (
        <div className="mt-6">
          <SegmentTabs<Tab>
            name="dept"
            label={unitLabel(key)}
            tabs={[
              { id: 'members', label: 'People', icon: Users },
              { id: 'projects', label: 'Projects', icon: FolderKanban },
              { id: 'blockers', label: 'Blockers', icon: OctagonAlert, count: unit.stats?.blockers },
              { id: 'handbook', label: 'Handbook', icon: BookOpen },
            ]}
            active={tab}
            onSelect={setTab}
          />
        </div>
      )}
      <div id="dept-panel" role={isDepartment(key) ? 'tabpanel' : undefined} aria-labelledby={isDepartment(key) ? `dept-tab-${tab}` : undefined} className="mt-5">
        {tab === 'members' && <MembersPane key={version} unit={key} userId={userId} canOpenAll={overview.can_manage} onOpen={onOpenMember} />}
        {isDepartment(key) && (tab === 'projects' || tab === 'blockers') && <ItemsPane key={tab} department={key} kind={tab} manages={manages} onChanged={onChanged} />}
        {isDepartment(key) && tab === 'handbook' && <HandbookPane department={key} manages={manages} userId={userId} seesAll={overview.can_manage} leads={overview.led_unit ?? null} />}
      </div>

      {!overview.can_manage && overview.my_unit === key && (
        <p className="mt-8 border-t border-zinc-200 pt-4 text-[13px] text-zinc-600">
          {overview.my_request ? `You asked ${overview.my_request.as_intern ? 'for an internship in' : 'to move to'} ${overview.my_request.team ? 'the Security Team' : unitLabel(overview.my_request.to_department)}.` : 'Better suited to another department?'}{' '}
          <button type="button" onClick={onMove} className={TEXT_BUTTON}>{overview.my_request ? 'See your request' : 'Ask to move'}</button>
          {overview.can_intern && !overview.my_request && <> or <button type="button" onClick={onIntern} className={TEXT_BUTTON}>ask for an internship next to your work</button></>}
        </p>
      )}
    </>
  );
};
