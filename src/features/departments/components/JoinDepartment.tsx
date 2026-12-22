import React, { useState } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { Banner, FIELD, PRIMARY, SMALL_LIGHT } from '../../../components/formControls';
import type { DepartmentId } from '../../../types/database';
import { useAction } from '../../people';
import { DEPARTMENT_IDS, UNIT_ABOUT } from '../departments.constants';
import { unitLabel } from '../departments.model';
import { cancelRequest, requestDepartment } from '../departments.service';
import type { DepartmentOverview } from '../departments.types';
import { UnitIcon } from './unitUi';

/** Choosing a department: for somebody without one, for moving to another, and for an internship next to the own position. A CEO decides. */
export const JoinDepartment: React.FC<{ overview: DepartmentOverview; asIntern: boolean; onBack?: () => void; onChanged: () => Promise<void> }> = ({ overview, asIntern, onBack, onChanged }) => {
  const [choice, setChoice] = useState<DepartmentId | null>(null);
  const [reason, setReason] = useState('');
  const action = useAction();
  const request = overview.my_request;
  const run = async (work: () => Promise<unknown>) => {
    if (await action.run(work)) await onChanged();
  };

  return (
    <div className="max-w-[640px]">
      {onBack && (
        <button type="button" onClick={onBack} className="-ml-2 mb-2 flex h-10 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-zinc-700 hover:text-black">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Your department
        </button>
      )}
      <h1 className="text-[26px] font-bold leading-tight tracking-tight text-black sm:text-[30px]">
        {request ? 'Your request is with the CEO' : asIntern ? 'Where do you want to be an intern?' : overview.my_unit ? 'Move to another department' : 'Where do you want to work?'}
      </h1>
      {asIntern && !request && <p className="mt-2 text-sm text-zinc-600">You keep your own position and learn this one next to it.</p>}
      <div className="mt-4"><Banner banner={action.error ? { kind: 'err', text: action.error } : null} /></div>

      {request ? (
        <div className="mt-2 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
          <div className="flex items-center gap-4">
            <UnitIcon unit={request.to_department} />
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-black">{unitLabel(request.to_department)}{request.as_intern && ', as an intern'}</p>
              <p className="text-[13px] text-zinc-600">Asked on {new Date(request.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}. You get a notification when it is decided.</p>
            </div>
          </div>
          {request.reason && <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-black">{request.reason}</p>}
          <button type="button" disabled={action.busy} onClick={() => void run(cancelRequest)} className={`${SMALL_LIGHT} mt-4`}>Take it back</button>
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (choice) void run(() => requestDepartment(choice, reason, asIntern)); }}>
          <div role="radiogroup" aria-label="Department" className="space-y-2">
            {DEPARTMENT_IDS.filter((id) => id !== (asIntern ? overview.led_unit : overview.my_unit)).map((id) => (
              <button key={id} type="button" role="radio" aria-checked={choice === id} onClick={() => setChoice(id)} className={`flex w-full cursor-pointer items-center gap-4 rounded-2xl border bg-white p-4 text-left ${choice === id ? 'border-black ring-1 ring-black' : 'border-zinc-200 hover:border-black'}`}>
                <UnitIcon unit={id} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-black">{unitLabel(id)}</span>
                  <span className="block text-[13px] leading-snug text-zinc-600">{UNIT_ABOUT[id]}</span>
                </span>
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${choice === id ? 'bg-black text-white' : 'border border-zinc-300'}`}>{choice === id && <Check className="h-4 w-4" aria-hidden="true" />}</span>
              </button>
            ))}
          </div>
          <label htmlFor="join-reason" className="mt-5 block text-sm font-semibold text-black">{asIntern ? 'What do you want to learn?' : 'What are you good at?'}</label>
          <textarea id="join-reason" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={asIntern ? 'The position you want, and why' : 'Skills, experience, what you want to do there'} className={`${FIELD} mt-2 resize-y py-3 leading-relaxed`} />
          <button type="submit" disabled={action.busy || !choice || reason.trim().length < 3} className={`${PRIMARY} mt-4`}>
            {action.busy ? 'Sending…' : choice ? `Ask ${asIntern ? 'for an internship in' : 'to join'} ${unitLabel(choice)}` : 'Choose a department'}
          </button>
        </form>
      )}
    </div>
  );
};
