import React, { useEffect, useState } from 'react';
import { dismissMember, fetchOrgPerson, reinstateMember, setMemberReapply } from '../people.service';
import type { MemberRow } from '../people.types';

interface RemovalProps {
  member: MemberRow;
  busy: boolean;
  apply: (work: () => Promise<unknown>) => void;
}

const WAYS = [
  { again: true, title: 'They can apply again', text: 'The same email can open a new account and ask to join. You approve it like any other request.' },
  { again: false, title: 'Remove for good', text: 'This email can never apply to Craftly again.' },
] as const;

/** The two ways to remove somebody (docs/decisions/0033). */
const WayPicker: React.FC<{ value: boolean | null; onChange: (again: boolean) => void }> = ({ value, onChange }) => (
  <div role="radiogroup" aria-label="Can they come back" className="space-y-2">
    {WAYS.map((way) => {
      const on = value === way.again;
      return (
        <button key={way.title} type="button" role="radio" aria-checked={on} onClick={() => onChange(way.again)} className={`flex w-full cursor-pointer items-start gap-3 rounded-xl border p-4 text-left ${on ? 'border-black ring-1 ring-black' : 'border-zinc-300 hover:border-black'}`}>
          <span aria-hidden="true" className={`mt-0.5 h-4 w-4 shrink-0 rounded-full border ${on ? 'border-[5px] border-black' : 'border-zinc-400'}`} />
          <span>
            <span className="block text-[14px] font-semibold text-black">{way.title}</span>
            <span className="mt-0.5 block text-[13px] leading-relaxed text-zinc-600">{way.text}</span>
          </span>
        </button>
      );
    })}
  </div>
);

export const RemoveMember: React.FC<RemovalProps> = ({ member, busy, apply }) => {
  const [open, setOpen] = useState(false);
  const [again, setAgain] = useState<boolean | null>(null);
  const [reason, setReason] = useState('');
  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className="h-11 w-full cursor-pointer rounded-xl border border-red-200 text-[14px] font-medium text-red-700 hover:border-red-600">Remove…</button>;
  }
  return (
    <>
      <p className="mb-3 text-[13px] leading-relaxed text-zinc-700">{member.name} is signed out at once and cannot sign in. Their API keys stop. The work they sent in stays with the company.</p>
      <WayPicker value={again} onChange={setAgain} />
      <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Reason" aria-label="Reason" className="mt-3 h-11 w-full rounded-xl border border-zinc-300 px-3.5 text-[14px] text-black placeholder:text-zinc-500 focus:border-black focus:outline-none" />
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setOpen(false)} className="h-11 cursor-pointer rounded-xl border border-zinc-300 text-[14px] font-medium text-black hover:border-black">Cancel</button>
        <button type="button" disabled={busy || again === null || reason.trim().length < 3} onClick={() => apply(() => dismissMember(member.id, reason, again === true))} className="h-11 cursor-pointer rounded-xl bg-red-600 text-[14px] font-semibold text-white hover:bg-red-700 disabled:cursor-default disabled:opacity-40">Remove</button>
      </div>
    </>
  );
};

/** Somebody already removed: change the choice, or bring the same account back. */
export const RemovedAccess: React.FC<RemovalProps> = ({ member, busy, apply }) => {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [again, setAgain] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    fetchOrgPerson(member.id).then((row) => {
      if (!live || !row) return;
      setSaved(row.may_reapply === true);
      setAgain(row.may_reapply === true);
    }, () => undefined);
    return () => {
      live = false;
    };
  }, [member.id]);
  return (
    <>
      <WayPicker value={again} onChange={setAgain} />
      <button type="button" disabled={busy || saved === null || again === saved} onClick={() => apply(() => setMemberReapply(member.id, again === true))} className="mt-3 h-11 w-full cursor-pointer rounded-xl bg-black text-[14px] font-semibold text-white hover:bg-zinc-800 disabled:cursor-default disabled:bg-zinc-200 disabled:text-zinc-500">
        Save
      </button>
      <button type="button" disabled={busy} onClick={() => apply(() => reinstateMember(member.id))} className="mt-2 h-11 w-full cursor-pointer rounded-xl border border-zinc-300 text-[14px] font-medium text-black hover:border-black disabled:opacity-50">
        Bring this account back
      </button>
    </>
  );
};
