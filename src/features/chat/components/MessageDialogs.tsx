import React, { useEffect, useState } from 'react';
import { Check, CheckCheck } from 'lucide-react';
import { SMALL_DARK } from '../../../components/formControls';
import { fetchMessageInfo } from '../chat.service';
import { choicesOf } from '../crypto/extra';
import type { ChatPerson, ShownMessage } from '../chat.types';
import { ChatDialog } from './chatUi';
import { PersonLine, personOf } from './PersonLine';

const BODY = 'min-h-0 overflow-y-auto overscroll-contain pb-5';
const HEAD = 'flex items-center gap-2 px-5 pb-1 pt-3 text-[13px] font-semibold text-zinc-600';

/** Who gave which reaction. */
export const ReactionsDialog: React.FC<{ message: ShownMessage; people: ChatPerson[]; userId: string; onRemove?: (emoji: string) => void; onClose: () => void }> = ({ message, people, userId, onRemove, onClose }) => (
  <ChatDialog title="Reactions" onClose={onClose}>
    <ul className={BODY}>
      {(message.reactions ?? []).flatMap((r) => r.by.map((id) => (
        <li key={`${r.emoji}${id}`}>
          <PersonLine person={personOf(people, id)} you={id === userId}>
            {id === userId && onRemove && <button type="button" onClick={() => onRemove(r.emoji)} className="h-9 cursor-pointer px-2 text-[13px] font-medium text-zinc-700 underline underline-offset-2">Take back</button>}
            <span className="text-[22px]">{r.emoji}</span>
          </PersonLine>
        </li>
      )))}
    </ul>
  </ChatDialog>
);

/** Who voted for what. */
export const VotesDialog: React.FC<{ message: ShownMessage; people: ChatPerson[]; userId: string; onClose: () => void }> = ({ message, people, userId, onClose }) => (
  <ChatDialog title={message.body} onClose={onClose}>
    <div className={BODY}>
      {choicesOf(message.extra)?.options.map((option, i) => {
        const by = (message.votes ?? []).filter((v) => v.choices.includes(i));
        return (
          <section key={i} aria-label={option}>
            <h3 className="flex justify-between gap-3 px-5 pb-1 pt-3 text-[14px] font-semibold text-black"><span className="[overflow-wrap:anywhere]">{option}</span><span className="shrink-0 font-medium text-zinc-600">{by.length === 1 ? '1 vote' : `${by.length} votes`}</span></h3>
            <ul>{by.map((v) => <li key={v.by}><PersonLine person={personOf(people, v.by)} you={v.by === userId} /></li>)}</ul>
          </section>
        );
      })}
    </div>
  </ChatDialog>
);

/** Who has opened the chat since the message was sent. */
export const InfoDialog: React.FC<{ message: ShownMessage; onClose: () => void }> = ({ message, onClose }) => {
  const [people, setPeople] = useState<Awaited<ReturnType<typeof fetchMessageInfo>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetchMessageInfo(message.id).then((rows) => live && setPeople(rows), (err: unknown) => live && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      live = false;
    };
  }, [message.id]);
  const seen = people?.filter((p) => p.seen) ?? [];
  const not = people?.filter((p) => !p.seen) ?? [];
  return (
    <ChatDialog title="Message info" onClose={onClose}>
      <div className={BODY}>
        <p className="px-5 text-[13px] text-zinc-600">Sent {new Date(message.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</p>
        {error && <p role="alert" className="mx-5 mt-3 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</p>}
        {!people && !error && <p className="px-5 py-3 text-[13px] text-zinc-600">Loading…</p>}
        {seen.length > 0 && <><h3 className={HEAD}><CheckCheck className="h-4 w-4 text-violet-600" aria-hidden="true" />Seen by {seen.length}</h3><ul>{seen.map((p) => <li key={p.id}><PersonLine person={p} /></li>)}</ul></>}
        {not.length > 0 && <><h3 className={HEAD}><Check className="h-4 w-4" aria-hidden="true" />Not seen yet</h3><ul>{not.map((p) => <li key={p.id}><PersonLine person={p} /></li>)}</ul></>}
      </div>
    </ChatDialog>
  );
};

/** Asked first: it cannot be undone. */
export const DeleteDialog: React.FC<{ message: ShownMessage; own: boolean; onClose: () => void; onDelete: () => void }> = ({ message, own, onClose, onDelete }) => (
  <ChatDialog title="Delete for everyone?" onClose={onClose}>
    <div className="px-5 pb-5">
      <p className="text-[13.5px] leading-relaxed text-zinc-700">{own ? 'The message' : `The message of ${message.sender_name}`} and its files go away for everybody in the chat. This cannot be undone.</p>
      <div className="mt-4 flex gap-2">
        <button type="button" onClick={onClose} className="h-11 flex-1 cursor-pointer rounded-xl border border-zinc-300 text-[14px] font-medium text-black hover:border-black">Keep it</button>
        <button type="button" autoFocus onClick={onDelete} className="h-11 flex-1 cursor-pointer rounded-xl bg-red-700 text-[14px] font-semibold text-snow hover:bg-red-800">Delete</button>
      </div>
    </div>
  </ChatDialog>
);

/** For how long a message stays at the top of the chat. */
export const PinDialog: React.FC<{ onClose: () => void; onPin: (days: number) => void }> = ({ onClose, onPin }) => {
  const [days, setDays] = useState(7);
  return (
    <ChatDialog title="Pin the message" onClose={onClose}>
      <div className="space-y-1 px-5 pb-5">
        <p className="pb-2 text-[13px] text-zinc-600">Everybody in the chat sees it at the top.</p>
        {[[1, '24 hours'], [7, '7 days'], [30, '30 days']].map(([n, label]) => (
          <label key={n} className="flex min-h-11 cursor-pointer items-center gap-3 text-[14.5px] text-black"><input type="radio" name="pin" checked={days === n} onChange={() => setDays(n as number)} className="h-5 w-5 accent-black" />{label}</label>
        ))}
        <button type="button" onClick={() => onPin(days)} className={`${SMALL_DARK} mt-3 w-full`}>Pin</button>
      </div>
    </ChatDialog>
  );
};
