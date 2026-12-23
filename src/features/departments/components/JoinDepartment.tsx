import React, { useState } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { Banner, FIELD, PRIMARY, SMALL_LIGHT } from '../../../components/formControls';
import { BRANCHES, useAction, type OrgBranch } from '../../people';
import { joinOptions, requestLine, unitLabel, withWhom, type JoinOption } from '../departments.model';
import { cancelRequest, requestDepartment } from '../departments.service';
import type { DepartmentOverview } from '../departments.types';
import { UnitIcon } from './unitUi';

interface JoinDepartmentProps {
  overview: DepartmentOverview;
  asIntern: boolean;
  onBack?: () => void;
  onChanged: () => Promise<void>;
}

/** The request that waits, and with whom it is. */
const WaitingRequest: React.FC<{ request: NonNullable<DepartmentOverview['my_request']>; busy: boolean; onCancel: () => void }> = ({ request, busy, onCancel }) => (
  <div className="mt-2 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
    <div className="flex items-center gap-4">
      <UnitIcon unit={request.to_department} team={request.team} />
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-black">{requestLine({ ...request, from_department: null, title: null })}</p>
        <p className="text-[13px] text-zinc-600">Asked on {new Date(request.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}. You get a notification when it is decided.</p>
      </div>
    </div>
    {request.decided_by.length > 0 && (
      <ul className="mt-3 space-y-0.5 text-[13px] text-zinc-700">
        {request.decided_by.map((d) => <li key={d.title}><span className="font-medium text-black">{d.name}</span>, {d.title}</li>)}
      </ul>
    )}
    {request.reason && <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-black">{request.reason}</p>}
    <button type="button" disabled={busy} onClick={onCancel} className={`${SMALL_LIGHT} mt-4`}>Take it back</button>
  </div>
);

/** Choosing a department: for somebody without one, for moving to another, and for an internship next to the own position. Its chief and head decide. */
export const JoinDepartment: React.FC<JoinDepartmentProps> = ({ overview, asIntern, onBack, onChanged }) => {
  const [choice, setChoice] = useState<JoinOption | null>(null);
  const [side, setSide] = useState<OrgBranch | null>(null);
  const [reason, setReason] = useState('');
  const action = useAction();
  const request = overview.my_request;
  const branch = overview.my_branch ?? side;
  const run = async (work: () => Promise<unknown>) => {
    if (await action.run(work)) await onChanged();
  };
  const send = () => {
    if (choice && branch) void run(() => requestDepartment({ department: choice.department, team: choice.team, branch, reason, asIntern }));
  };

  return (
    <div className="max-w-[640px]">
      {onBack && (
        <button type="button" onClick={onBack} className="-ml-2 mb-2 flex h-10 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-zinc-700 hover:text-black">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Your department
        </button>
      )}
      <h1 className="text-[26px] font-bold leading-tight tracking-tight text-black sm:text-[30px]">
        {request ? `Your request is with ${withWhom(request.decided_by)}` : asIntern ? 'Where do you want to be an intern?' : overview.my_unit ? 'Move to another department' : 'Where do you want to work?'}
      </h1>
      {!request && <p className="mt-2 text-sm text-zinc-600">{asIntern ? 'You keep your own position and learn this one next to it.' : 'The chief and the head of the department read your request and give you a position.'}</p>}
      <div className="mt-4"><Banner banner={action.error ? { kind: 'err', text: action.error } : null} /></div>

      {request ? (
        <WaitingRequest request={request} busy={action.busy} onCancel={() => void run(cancelRequest)} />
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); send(); }}>
          <div role="radiogroup" aria-label="Department" className="space-y-2">
            {joinOptions(overview, asIntern).map((option) => {
              const on = choice?.label === option.label;
              return (
                <button key={option.label} type="button" role="radio" aria-checked={on} onClick={() => setChoice(option)} className={`flex w-full cursor-pointer items-center gap-4 rounded-2xl border bg-white p-4 text-left ${on ? 'border-black ring-1 ring-black' : 'border-zinc-200 hover:border-black'}`}>
                  <UnitIcon unit={option.department} team={option.team} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-black">{option.label}</span>
                    <span className="block text-[13px] leading-snug text-zinc-600">{option.about}</span>
                  </span>
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${on ? 'bg-black text-white' : 'border border-zinc-300'}`}>{on && <Check className="h-4 w-4" aria-hidden="true" />}</span>
                </button>
              );
            })}
          </div>
          {!overview.my_branch && (
            <div className="mt-5">
              <p id="join-side" className="text-sm font-semibold text-black">Your side</p>
              <p className="mt-0.5 text-[13px] text-zinc-600">Each department has a male and a female side with its own chief.</p>
              <div role="radiogroup" aria-labelledby="join-side" className="mt-2 grid grid-cols-2 gap-2">
                {BRANCHES.map((b) => (
                  <button key={b.id} type="button" role="radio" aria-checked={side === b.id} onClick={() => setSide(b.id)} className={`h-11 cursor-pointer rounded-xl border text-sm font-medium ${side === b.id ? 'border-black bg-black text-white' : 'border-zinc-300 bg-white text-black hover:border-black'}`}>{b.label}</button>
                ))}
              </div>
            </div>
          )}
          <label htmlFor="join-reason" className="mt-5 block text-sm font-semibold text-black">{asIntern ? 'What do you want to learn?' : 'What are you good at?'}</label>
          <textarea id="join-reason" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={asIntern ? 'The position you want, and why' : 'Skills, experience, what you want to do there'} className={`${FIELD} mt-2 resize-y py-3 leading-relaxed`} />
          <button type="submit" disabled={action.busy || !choice || !branch || reason.trim().length < 3} className={`${PRIMARY} mt-4`}>
            {action.busy ? 'Sending…' : !choice ? 'Choose a department' : !branch ? 'Choose your side' : `Ask ${asIntern ? 'for an internship in' : 'to join'} ${choice.team ? 'the Security Team' : unitLabel(choice.department)}`}
          </button>
        </form>
      )}
    </div>
  );
};
