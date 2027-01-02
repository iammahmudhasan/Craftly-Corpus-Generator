import React, { useState } from 'react';
import { Banner, PRIMARY } from '../../../components/formControls';
import { UserAvatar } from '../../../components/UserAvatar';
import { MessageButton, useCanStartChat } from '../../chat';
import { PositionPicker, choiceProblem, useAction, type OrgChart, type PositionChoice } from '../../people';
import { requestLine, unitLabel } from '../departments.model';
import { changeStaffPosition, placeApplicant } from '../departments.service';
import type { JoinRequest, UnitKey, UnitMember } from '../departments.types';
import { Sheet, SheetClose } from './MemberSheet';

interface LeadPositionProps {
  chart: OrgChart;
  unit: UnitKey;
  memberId: string;
  start: PositionChoice;
  /** They asked for an internship next to their own position. */
  asIntern?: boolean;
  label: string;
  save: (choice: PositionChoice) => Promise<unknown>;
  onSaved: () => Promise<void> | void;
}

/** A working position of the own department, given by its chief or head. */
const LeadPosition: React.FC<LeadPositionProps> = ({ chart, unit, memberId, start, asIntern = false, label, save, onSaved }) => {
  const [choice, setChoice] = useState(start);
  const action = useAction();
  const same = choice.positionKey === start.positionKey && (choice.intern === null || choice.intern === start.intern) && choice.workArea === start.workArea;
  const submit = async () => {
    const problem = choiceProblem(chart, choice, memberId);
    if (problem) action.setError(problem);
    else if (await action.run(() => save(choice))) await onSaved();
  };
  return (
    <div className="space-y-4">
      <Banner banner={action.error ? { kind: 'err', text: action.error } : null} />
      <PositionPicker
        chart={chart}
        area={unit}
        choice={choice}
        sideKnown={start.branch !== null}
        asIntern={asIntern}
        onChange={(next) => {
          action.setError(null);
          setChoice({ ...next, intern: asIntern ? true : next.intern });
        }}
      />
      <button type="button" disabled={action.busy || same || !choice.positionKey} onClick={() => void submit()} className={PRIMARY}>{action.busy ? 'Saving…' : label}</button>
    </div>
  );
};

/** Answering a request: who they are, what they wrote, and the position they get. */
export const PlaceDialog: React.FC<{ request: JoinRequest; chart: OrgChart; onClose: () => void; onPlaced: () => Promise<void> }> = ({ request: r, chart, onClose, onPlaced }) => {
  const canMessage = useCanStartChat();
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet label={r.name} onClose={onClose}>
      <header className="flex items-center gap-4 px-5 py-5">
        <UserAvatar name={r.name} avatarUrl={r.avatar_url} size="md" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[17px] font-bold text-black">{r.name}</h2>
          <p className="text-[13px] text-zinc-600">{requestLine(r)}</p>
        </div>
        <SheetClose onClose={onClose} />
      </header>
      <div className="space-y-5 overflow-y-auto overscroll-contain px-5 pb-6">
        {r.reason && <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-black">{r.reason}</p>}
        {canMessage && <MessageButton userId={r.requester_id} name={r.name} onError={setError} />}
        {error && <Banner banner={{ kind: 'err', text: error }} />}
        <section aria-label="Position">
          <h3 className="mb-3 text-[13px] font-semibold text-black">Position in {unitLabel(r.to_department)}</h3>
          <LeadPosition
            chart={chart}
            unit={r.to_department}
            memberId={r.requester_id}
            start={{ positionKey: null, branch: r.branch, interim: false, intern: r.as_intern ? true : null, workArea: null }}
            asIntern={r.as_intern}
            label={r.as_intern ? 'Start this internship' : 'Give this position'}
            save={(choice) => placeApplicant(r.id, choice)}
            onSaved={async () => {
              await onPlaced();
              onClose();
            }}
          />
        </section>
      </div>
    </Sheet>
  );
};

/** Another working position for one of the own staff, or permanent instead of intern. */
export const StaffPosition: React.FC<{ member: UnitMember; place: NonNullable<UnitMember['place']>; unit: UnitKey; chart: OrgChart; onChanged: () => Promise<void> }> = ({ member, place, unit, chart, onChanged }) => (
  <section aria-label="Position">
    <h3 className="mb-3 text-[13px] font-semibold text-black">Position</h3>
    <LeadPosition
      chart={chart}
      unit={unit}
      memberId={member.id}
      start={{ positionKey: place.key, branch: member.branch, interim: false, intern: place.intern, workArea: place.area_key ?? null }}
      label="Change position"
      save={(choice) => changeStaffPosition(member.id, choice)}
      onSaved={onChanged}
    />
  </section>
);
