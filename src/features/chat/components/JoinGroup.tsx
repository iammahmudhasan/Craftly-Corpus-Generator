import React, { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { SMALL_DARK, SMALL_LIGHT } from '../../../components/formControls';
import { openChatInvite } from '../chat.service';

/** What opens from a link to a group. */
export const JoinGroup: React.FC<{ invite: string; onOpened: (key: string) => void; onClose: () => void }> = ({ invite, onOpened, onClose }) => {
  const [group, setGroup] = useState<{ name: string; people: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async (join: boolean) => {
    setBusy(true);
    try {
      const found = await openChatInvite(invite, join);
      if (found.key) return onOpened(found.key);
      setGroup(found);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };
  useEffect(() => void open(false), [invite]);
  return (
    <div className="flex h-full flex-1 flex-col items-center justify-center bg-paper px-8 text-center">
      <span className="grid h-20 w-20 place-items-center rounded-full border border-zinc-300 bg-white text-black"><Users className="h-9 w-9" aria-hidden="true" /></span>
      <h2 className="mt-4 text-[19px] font-bold text-black">{group?.name ?? (error ? 'Not opened' : 'Opening the link…')}</h2>
      {group && <p className="mt-1 text-[14px] text-zinc-600">Group, {group.people} people</p>}
      {error && <p role="alert" className="mt-2 max-w-sm text-[14px] text-red-700">{error}</p>}
      <div className="mt-5 flex gap-2">
        <button type="button" onClick={onClose} className={SMALL_LIGHT}>Back to the chats</button>
        {group && <button type="button" disabled={busy} onClick={() => void open(true)} className={SMALL_DARK}>Join the group</button>}
      </div>
    </div>
  );
};
