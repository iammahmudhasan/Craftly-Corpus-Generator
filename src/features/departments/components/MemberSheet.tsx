import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { UserAvatar } from '../../../components/UserAvatar';
import { Banner } from '../../../components/formControls';
import { MessageButton, useCanStartChat } from '../../chat';
import { memberNote } from '../departments.model';
import type { MemberActivity, UnitMember } from '../departments.types';
import { Stats } from './unitUi';

/** What a member did in the last 30 days. */
export const ActivitySummary: React.FC<{ activity: MemberActivity }> = ({ activity }) => (
  <section aria-label="Last 30 days">
    <h3 className="mb-3 text-[13px] font-semibold text-black">Last 30 days</h3>
    <Stats items={[['Active days', activity.active_days], ['Uploads', activity.uploads.toLocaleString()], ['Accepted', activity.accepted], ['To review', activity.waiting]]} />
  </section>
);

/** A dialog that closes with Escape and a tap outside, from the bottom on a phone. */
export const Sheet: React.FC<{ label: string; onClose?: () => void; children: React.ReactNode }> = ({ label, onClose, children }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-shade/50 sm:items-center sm:p-6" onClick={(e) => e.target === e.currentTarget && onClose?.()}>
      <div role="dialog" aria-modal="true" aria-label={label} className="flex max-h-[92dvh] w-full max-w-[520px] flex-col rounded-t-2xl bg-white pb-[env(safe-area-inset-bottom)] sm:rounded-2xl">{children}</div>
    </div>
  );
};

export const SheetClose: React.FC<{ onClose?: () => void }> = ({ onClose }) => (
  <button type="button" onClick={onClose} aria-label="Close" className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-lg text-zinc-600 hover:bg-zinc-100 hover:text-black"><X className="h-5 w-5" /></button>
);

/** A chief's or head's look at one of their people, or a member's at themselves. */
export const MemberSheet: React.FC<{ member: UnitMember; userId: string; onClose: () => void; children?: React.ReactNode }> = ({ member, userId, onClose, children }) => {
  const canMessage = useCanStartChat() && member.id !== userId;
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet label={member.name} onClose={onClose}>
      <header className="flex items-center gap-4 px-5 py-5">
        <UserAvatar name={member.name} avatarUrl={member.avatar_url} size="md" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[17px] font-bold text-black">{member.name}</h2>
          <p className="truncate text-[13px] text-zinc-600">{memberNote(member)}</p>
        </div>
        <SheetClose onClose={onClose} />
      </header>
      <div className="space-y-6 overflow-y-auto overscroll-contain px-5 pb-6">
        {canMessage && <div className="space-y-3"><MessageButton userId={member.id} name={member.name} onError={setError} />{error && <Banner banner={{ kind: 'err', text: error }} />}</div>}
        {member.activity && <ActivitySummary activity={member.activity} />}
        {children}
      </div>
    </Sheet>
  );
};
