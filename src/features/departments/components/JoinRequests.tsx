import React from 'react';
import { Banner, SMALL_DARK, SMALL_LIGHT } from '../../../components/formControls';
import { UserAvatar } from '../../../components/UserAvatar';
import { useAction } from '../../people';
import { requestLine, withWhom } from '../departments.model';
import { declineRequest } from '../departments.service';
import type { JoinRequest } from '../departments.types';

const askedOn = (at: string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });

interface JoinRequestsProps {
  requests: JoinRequest[];
  /** For the CEOs, who see every request: whose it is. */
  showDecider?: boolean;
  onPlace: (request: JoinRequest) => void;
  onChanged: () => void;
}

/** Who wants to join. The chief and the head of the department answer, and the CEOs can too. */
export const JoinRequests: React.FC<JoinRequestsProps> = ({ requests, showDecider = false, onPlace, onChanged }) => {
  const action = useAction();
  if (requests.length === 0) return null;
  return (
    <section aria-label="Requests to join" className="mt-6">
      <h2 className="text-sm font-semibold text-black">Want to join</h2>
      {action.error && <div className="mt-3"><Banner banner={{ kind: 'err', text: action.error }} /></div>}
      <ul className="mt-3 grid gap-3 md:grid-cols-2">
        {requests.map((r) => (
          <li key={r.id} className="flex flex-col rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
            <div className="flex items-center gap-3">
              <UserAvatar name={r.name} avatarUrl={r.avatar_url} size="md" />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-black">{r.name}</p>
                <p className="text-[13px] text-zinc-600">{requestLine(r)}</p>
              </div>
            </div>
            {r.reason && <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-black">{r.reason}</p>}
            <p className="mt-3 text-[13px] text-zinc-600">
              Asked on {askedOn(r.created_at)}{r.branch && `, ${r.branch} side`}
              {(showDecider || !r.can_decide) && `. ${r.decided_by.length > 0 ? `With ${withWhom(r.decided_by)}` : showDecider ? 'No chief or head there yet, so it is yours' : 'A CEO decides'}`}
            </p>
            {!r.signed && <p className="mt-2 text-[13px] text-amber-800">Has not signed the Code of Conduct yet, so a position has to wait.</p>}
            {r.can_decide && (
              <div className="mt-auto flex flex-wrap gap-2 pt-4">
                <button type="button" disabled={!r.signed} onClick={() => onPlace(r)} className={SMALL_DARK}>Give a position</button>
                <button type="button" disabled={action.busy} onClick={() => void action.run(() => declineRequest(r.id)).then(onChanged)} className={SMALL_LIGHT}>Decline</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};
