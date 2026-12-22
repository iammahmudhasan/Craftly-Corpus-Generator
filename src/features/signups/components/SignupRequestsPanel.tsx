import React from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { SIGNUP_STATUS_LABEL } from '../signups.constants';
import { useSignupRequests } from '../signups.controller';
import type { SignupDecision, SignupRequest } from '../signups.types';

const STATUS_STYLE: Record<SignupRequest['status'], string> = {
  pending: 'bg-amber-50 text-amber-800',
  approved: 'bg-emerald-50 text-emerald-800',
  rejected: 'bg-zinc-100 text-zinc-500',
};

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '');

const Row: React.FC<{
  row: SignupRequest;
  busy: boolean;
  selected: boolean;
  onToggle: (userId: string) => void;
  onDecide: (userId: string, decision: SignupDecision) => void;
}> = ({ row, busy, selected, onToggle, onDecide }) => (
  <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
    {row.status === 'pending' && (
      <input
        type="checkbox"
        checked={selected}
        disabled={busy}
        onChange={() => onToggle(row.user_id)}
        aria-label={`Select ${row.full_name || row.email || 'sign-up'}`}
        className="h-4 w-4 shrink-0 accent-black"
      />
    )}
    <div className="min-w-[12rem] flex-1">
      <p className="text-[13.5px] font-semibold text-black">{row.full_name || 'No name given'}</p>
      <p className="break-words text-[12px] text-zinc-500">
        <span className="mr-2">{row.email}</span>{' '}
        <span className={`${row.email_verified ? 'text-emerald-700' : 'text-zinc-400'}`}>
          {row.email_verified ? 'email verified' : 'email not verified'}
        </span>
      </p>
      <p className="text-[11.5px] text-zinc-400">Signed up {when(row.requested_at)}</p>
      {row.removed_before && <p className="mt-1 text-[12.5px] font-medium text-amber-800">Was here before. Removed {new Date(row.removed_before).toLocaleDateString()}.</p>}
    </div>
    <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${STATUS_STYLE[row.status]}`}>
      {SIGNUP_STATUS_LABEL[row.status]}
    </span>
    {row.status !== 'approved' && (
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onDecide(row.user_id, 'approve')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-black px-3 py-1.5 text-[12.5px] font-semibold text-white disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          Approve
        </button>
        {row.status === 'pending' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onDecide(row.user_id, 'reject')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-[12.5px] font-semibold text-zinc-700 disabled:opacity-50"
          >
            <X className="h-3.5 w-3.5" />
            Reject
          </button>
        )}
      </div>
    )}
  </li>
);

/** Sign-ups waiting for approval: a new account can sign in only after someone who runs the workspace approves it. */
export const SignupRequestsPanel: React.FC<{ marker: string; onDecided: () => void }> = ({ marker, onDecided }) => {
  const { pendingRows, rejectedRows, pending, loading, error, busyId, decide, waiting, chosen, toggle, toggleAll, decideChosen } = useSignupRequests(marker, onDecided);
  const list = (rows: SignupRequest[]) => (
    <ul className="divide-y divide-zinc-100 rounded-2xl border border-zinc-200/90 bg-white">
      {rows.map((row) => (
        <Row key={row.user_id} row={row} busy={busyId === row.user_id || busyId === 'chosen'} selected={chosen.includes(row.user_id)} onToggle={toggle} onDecide={(id, d) => void decide(id, d)} />
      ))}
    </ul>
  );
  const decideAll = (decision: SignupDecision) => {
    const n = chosen.length;
    if (window.confirm(`${decision === 'approve' ? 'Approve' : 'Reject'} ${n} ${n === 1 ? 'account' : 'accounts'}?`)) void decideChosen(decision);
  };
  return (
    <section aria-label="Waiting for approval" className="space-y-4">
      <div>
        <h2 className="text-[15px] font-bold text-black">
          Waiting for approval <span className="font-medium tabular-nums text-zinc-600">{pending}</span>
        </h2>
        <p className="mt-0.5 text-[13px] text-zinc-600">They cannot sign in until you approve them. Approve only people you know.</p>
      </div>
      {waiting.length > 1 && <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
          <label className="flex cursor-pointer items-center gap-2 text-zinc-700">
            <input type="checkbox" checked={chosen.length === waiting.length} disabled={busyId !== null} onChange={toggleAll} className="h-4 w-4 accent-black" />
            Select all
          </label>
        {chosen.length > 0 && (
          <span className="flex gap-2">
            <button type="button" disabled={busyId !== null} onClick={() => decideAll('approve')} className="inline-flex items-center gap-1.5 rounded-lg bg-black px-3 py-1.5 text-[12.5px] font-semibold text-white disabled:opacity-50">
              {busyId === 'chosen' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              Approve {chosen.length}
            </button>
            <button type="button" disabled={busyId !== null} onClick={() => decideAll('reject')} className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-[12.5px] font-semibold text-zinc-700 disabled:opacity-50">
              <X className="h-3.5 w-3.5" />
              Reject {chosen.length}
            </button>
          </span>
        )}
      </div>}
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-[12.5px] text-red-700">{error}</p>}
      {loading && pendingRows.length === 0 ? (
        <p className="flex items-center gap-2 text-[13px] text-zinc-600">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading sign-ups…
        </p>
      ) : pendingRows.length === 0 ? (
        !error && <p className="text-[13px] text-zinc-600">Nobody is waiting. A new sign-up appears here by itself.</p>
      ) : (
        list(pendingRows)
      )}
      {rejectedRows.length > 0 && (
        <details>
          <summary className="cursor-pointer text-[13px] font-medium text-zinc-700">Rejected in the last 30 days ({rejectedRows.length})</summary>
          <div className="mt-3">{list(rejectedRows)}</div>
        </details>
      )}
    </section>
  );
};
