import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { PRIMARY } from '../../../components/formControls';
import type { ChatEntry, ShownMessage } from '../chat.types';
import type { ChatSelf } from '../chatThread.controller';
import { forwardMessage, FORWARD_AT_ONCE } from '../forward';
import { ChatAvatar, ChatDialog, SearchField } from './chatUi';

/** Sends a message on to other chats. */
export const ForwardDialog: React.FC<{ message: ShownMessage; chats: ChatEntry[]; self: ChatSelf; onClose: () => void; onDone: (key: string | null) => void }> = ({ message, chats, self, onClose, onDone }) => {
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wanted = search.trim().toLowerCase();
  const shown = chats.filter((c) => !c.gone && (!c.admins_send || c.admin) && (!wanted || c.name.toLowerCase().includes(wanted)));
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await forwardMessage(message, picked, self);
      onDone(picked.length === 1 ? picked[0] : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };
  return (
    <ChatDialog title="Forward to" onClose={onClose}>
      <div className="shrink-0 px-5 pb-3"><SearchField value={search} onChange={setSearch} label="Search chats" /></div>
      {error && <p role="alert" className="mx-5 mb-3 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</p>}
      <ul className="h-[55dvh] min-h-0 flex-1 overflow-y-auto overscroll-contain sm:h-[380px]">
        {shown.map((c) => {
          const on = picked.includes(c.key);
          return (
            <li key={c.key}>
              <button type="button" aria-pressed={on} disabled={busy || (!on && picked.length >= FORWARD_AT_ONCE)} onClick={() => setPicked(on ? picked.filter((k) => k !== c.key) : [...picked, c.key])} className="flex w-full cursor-pointer items-center gap-3 px-5 py-2 text-left hover:bg-zinc-50 disabled:opacity-50">
                <ChatAvatar chat={c} small />
                <span className="min-w-0 flex-1 truncate text-[14.5px] font-semibold text-black">{c.name}</span>
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border ${on ? 'border-ink bg-ink text-white' : 'border-zinc-300'}`} aria-hidden="true">{on && <Check className="h-4 w-4" />}</span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-5 py-6 text-center text-[13px] text-zinc-600">No chat with this name.</li>}
      </ul>
      <div className="shrink-0 border-t border-zinc-100 p-4"><button type="button" disabled={busy || !picked.length} onClick={() => void send()} className={PRIMARY}>{busy ? 'Sending…' : picked.length ? `Forward to ${picked.length === 1 ? '1 chat' : `${picked.length} chats`}` : `Choose up to ${FORWARD_AT_ONCE} chats`}</button></div>
    </ChatDialog>
  );
};
