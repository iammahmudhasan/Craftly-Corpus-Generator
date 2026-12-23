import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { UserAvatar } from '../../../components/UserAvatar';
import { MessageButton, useCanStartChat } from '../../chat';
import { EVENT_LABELS, PLAIN_MEMBER_KEY } from '../people.constants';
import { useAction } from '../people.controller';
import { areaOf, canIntern, choiceProblem, mayInternBeside } from '../people.model';
import { fetchMemberHistory, setMemberPosition } from '../people.service';
import type { MemberEvent, MemberRow, OrgBranch, OrgChart, PositionArea, PositionChoice } from '../people.types';
import { MemberInternship } from './MemberInternship';
import { MemberSignaturePanel } from './MemberSignaturePanel';
import { PositionPicker } from './PositionPicker';
import { RemovedAccess, RemoveMember } from './MemberRemoval';

interface MemberDialogProps {
  member: MemberRow;
  chart: OrgChart;
  isSelf: boolean;
  /** Opened to check a signature: the signed record comes before the position. */
  recordFirst?: boolean;
  /** The department to offer first, for somebody who is not in it yet. */
  startArea?: PositionArea;
  /** They asked for an internship next to their position, not to move. */
  startIntern?: boolean;
  /** The side they gave when asking. */
  startBranch?: OrgBranch | null;
  /** Shown under the name, before the position. */
  summary?: React.ReactNode;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}

const Block: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section aria-label={title} className="border-t border-zinc-100 px-5 py-5 sm:px-6">
    <h3 className="mb-3 text-[13px] font-semibold text-black">{title}</h3>
    {children}
  </section>
);

/** One member: place, move, take off the position, remove, and the signed record. */
export const MemberDialog: React.FC<MemberDialogProps> = ({ member, chart, isSelf, recordFirst = false, startArea, startIntern = false, startBranch = null, summary, onClose, onChanged }) => {
  const current = chart.positions.find((p) => p.key === member.position_key) ?? null;
  const own = current ? areaOf(current) : 'member';
  const moving = startArea !== undefined && startArea !== own && !startIntern;
  const [area, setArea] = useState<PositionArea>(moving ? startArea : own);
  const [choice, setChoice] = useState<PositionChoice>({
    positionKey: moving ? null : member.position_key ?? PLAIN_MEMBER_KEY,
    branch: member.branch ?? startBranch,
    interim: !moving && member.interim,
    intern: canIntern(current) ? member.intern : null,
  });
  const [history, setHistory] = useState<MemberEvent[]>([]);
  const action = useAction();
  const canMessage = useCanStartChat() && !isSelf && member.status !== 'dismissed';
  const locked = isSelf || current?.level === 'chairman';
  const unchanged = choice.positionKey === member.position_key && choice.branch === member.branch && choice.interim === member.interim && (choice.intern === null || choice.intern === member.intern);
  const promoting = member.intern && choice.intern === false && choice.positionKey === member.position_key;

  useEffect(() => {
    let live = true;
    fetchMemberHistory(member.id).then((h) => live && setHistory(h), () => undefined);
    return () => {
      live = false;
    };
  }, [member.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const apply = async (work: () => Promise<unknown>) => {
    if (await action.run(work)) {
      await onChanged();
      onClose();
    }
  };
  const save = () => {
    const problem = choiceProblem(chart, choice, member.id);
    if (problem) action.setError(problem);
    else void apply(() => setMemberPosition(member.id, choice));
  };

  const signedRecord = member.signed_version !== null && (
    <Block title="Signed Code of Conduct"><MemberSignaturePanel userId={member.id} /></Block>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-shade/50 sm:items-center sm:p-6" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={member.name} className="max-h-[92dvh] w-full max-w-[520px] overflow-y-auto overscroll-contain rounded-t-2xl bg-white sm:rounded-2xl">
        <header className="flex items-center gap-4 px-5 py-5 sm:px-6">
          <UserAvatar name={member.name} avatarUrl={member.avatar_url} size="md" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[17px] font-bold text-black">{member.name}</h2>
            <p className="truncate text-[13px] text-zinc-600">{member.email}</p>
            <p className="text-[13px] text-zinc-600">
              {member.status === 'waiting' ? 'No position yet' : member.status === 'dismissed' ? 'Removed' : member.title} · joined {new Date(member.joined_at).toLocaleDateString()}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="cursor-pointer self-start rounded-lg p-2 text-zinc-600 hover:bg-zinc-100 hover:text-black"><X className="h-5 w-5" /></button>
        </header>
        {action.error && <p role="alert" className="mx-5 mb-4 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700 sm:mx-6">{action.error}</p>}

        {canMessage && <div className="px-5 pb-5 sm:px-6"><MessageButton userId={member.id} name={member.name} onError={action.setError} /></div>}
        {summary}
        {recordFirst && signedRecord}
        {member.status === 'dismissed' ? (
          <Block title="Access"><RemovedAccess member={member} busy={action.busy} apply={(work) => void apply(work)} /></Block>
        ) : locked ? (
          <Block title="Position">
            <p className="text-[13px] text-zinc-700">{isSelf ? 'You cannot change your own position. Another CEO or the Chairman can.' : 'The Chairman’s position cannot be changed here.'}</p>
          </Block>
        ) : (
          <Block title="Position">
            <PositionPicker chart={chart} area={area} onAreaChange={setArea} choice={choice} onChange={setChoice} />
            <button type="button" disabled={action.busy || unchanged || !choice.positionKey} onClick={save} className="mt-4 h-11 w-full cursor-pointer rounded-xl bg-black text-[14px] font-semibold text-white hover:bg-zinc-800 disabled:cursor-default disabled:bg-zinc-200 disabled:text-zinc-500">
              {promoting ? 'Make permanent' : current ? 'Change position' : 'Give this position'}
            </button>
            {current && (
              <button type="button" disabled={action.busy} onClick={() => void apply(() => setMemberPosition(member.id, { positionKey: null, branch: null, interim: false, intern: null }))} className="mt-2 h-11 w-full cursor-pointer rounded-xl border border-zinc-300 text-[14px] font-medium text-black hover:border-black disabled:opacity-50">
                Take off this position
              </button>
            )}
          </Block>
        )}

        {!locked && current && member.status === 'placed' && mayInternBeside(member, current) && (
          <Block title="Internship next to this position">
            <MemberInternship member={member} chart={chart} own={current} startArea={startIntern ? startArea : undefined} busy={action.busy} apply={(work) => void apply(work)} />
          </Block>
        )}

        {!recordFirst && signedRecord}

        {history.length > 0 && (
          <Block title="History">
            <ul className="space-y-2 text-[13px] text-zinc-700">
              {history.map((h) => (
                <li key={h.id}>
                  <span className="text-black">{EVENT_LABELS[h.action]}{['placed', 'intern_started', 'intern_ended'].includes(h.action) ? ` ${h.detail}` : h.action === 'dismissed' ? `: ${h.detail}` : ''}</span>
                  <span className="block text-[12px] text-zinc-600">{new Date(h.created_at).toLocaleString()}{h.actor ? `, by ${h.actor}` : ''}</span>
                </li>
              ))}
            </ul>
          </Block>
        )}

        {member.status !== 'dismissed' && !locked && (
          <Block title="Remove from the company"><RemoveMember member={member} busy={action.busy} apply={(work) => void apply(work)} /></Block>
        )}
      </div>
    </div>
  );
};
