import React from 'react';
import { KeyRound, LockKeyhole } from 'lucide-react';
import type { ChatEntry } from '../chat.types';
import { useSecurityNumber } from '../chatKeys.controller';
import { useKeyState } from '../crypto/session';

/** Above the list: what this person still has to do for their keys. */
export const ChatKeysNotice: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const { status, backup } = useKeyState();
  if (status === 'starting' || (status === 'ready' && backup)) return null;
  if (status === 'failed') return <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700">Your chat keys could not be opened. Check your connection; it is tried again by itself.</p>;
  const locked = status === 'locked';
  return (
    <div className="flex items-start gap-3 rounded-xl border border-zinc-300 bg-white p-3.5">
      {locked ? <LockKeyhole className="mt-0.5 h-5 w-5 shrink-0 text-black" aria-hidden="true" /> : <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-black" aria-hidden="true" />}
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold text-black">{locked ? 'Your chats are locked on this device' : 'Save your recovery code'}</p>
        <p className="mt-0.5 text-[13px] leading-relaxed text-zinc-700">{locked ? 'Enter your recovery code to read and write here.' : 'Without it, a new phone or browser cannot open your messages. Nobody can reset it for you.'}</p>
        <button type="button" onClick={onOpen} className="mt-2.5 h-9 cursor-pointer rounded-lg bg-ink px-4 text-[13px] font-semibold text-white hover:bg-zinc-800">{locked ? 'Unlock' : 'Get the code'}</button>
      </div>
    </div>
  );
};

/** In place of the composer while the keys are not open. */
export const KeysClosed: React.FC = () => {
  const { status } = useKeyState();
  return (
    <p className="shrink-0 border-t border-zinc-200 bg-white px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-center text-[13px] text-zinc-700">
      {status === 'locked' ? 'Your chats are locked on this device. Go back to the list and press Unlock.' : status === 'failed' ? 'Your chat keys could not be opened. Trying again…' : <span className="inline-block animate-[chatFade_200ms_ease-out_500ms_both]">Opening your chat keys…</span>}
    </p>
  );
};

export const SecurityNumber: React.FC<{ chat: ChatEntry }> = ({ chat }) => {
  const digits = useSecurityNumber(chat.key, chat.kind === 'direct' ? chat.other_id : null);
  return (
    <section aria-label="Encryption" className="mx-5 mb-4 rounded-xl bg-zinc-100 px-4 py-3.5">
      <h4 className="flex items-center gap-2 text-[14px] font-semibold text-black"><LockKeyhole className="h-4 w-4" aria-hidden="true" />End-to-end encrypted</h4>
      <p className="mt-1 text-[13px] leading-relaxed text-zinc-700">
        {chat.kind === 'direct' ? 'Only the two of you can read the messages. No CEO, admin or the server can.' : 'Only the people below can read the messages. The server cannot.'}
      </p>
      {digits && (
        <>
          <p className="mt-3 text-[13px] text-zinc-700">Security number. Compare it with {chat.name}, side by side or on a call. If it is the same, nobody is in between.</p>
          <p aria-label="Security number" className="mt-2 grid grid-cols-4 gap-x-3 gap-y-1 text-center font-mono text-[14px] tabular-nums text-black">{digits.map((d, i) => <span key={i}>{d}</span>)}</p>
        </>
      )}
    </section>
  );
};
