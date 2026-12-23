import React from 'react';
import { Check } from 'lucide-react';
import type { ShownMessage } from '../chat.types';

/** The answers of a poll. A tap votes; a second tap takes the vote back. */
export const PollCard: React.FC<{ message: ShownMessage; own: boolean; userId: string; onVote?: (choices: number[]) => void; onVotes: () => void }> = ({ message, own, userId, onVote, onVotes }) => {
  const poll = message.extra?.poll;
  if (!poll) return null;
  const votes = message.votes ?? [];
  const mine = votes.find((v) => v.by === userId)?.choices ?? [];
  const people = votes.filter((v) => v.choices.length).length;
  const count = (i: number) => votes.filter((v) => v.choices.includes(i)).length;
  const most = Math.max(1, ...poll.options.map((_, i) => count(i)));
  return (
    <div className="w-[min(68vw,300px)] pt-1">
      <p className="font-semibold [overflow-wrap:anywhere]">{message.body}</p>
      <p className={`text-[12.5px] ${own ? 'text-zinc-300' : 'text-zinc-600'}`}>{poll.many ? 'Choose one or more' : 'Choose one'}</p>
      <ul className="mt-2 space-y-2.5">
        {poll.options.map((option, i) => {
          const on = mine.includes(i);
          return (
            <li key={i}>
              <button type="button" role={poll.many ? 'checkbox' : 'radio'} aria-checked={on} disabled={!onVote} aria-label={`${option}, ${count(i)} votes`} onClick={() => onVote?.(on ? mine.filter((c) => c !== i) : poll.many ? [...mine, i] : [i])} className="flex w-full cursor-pointer items-start gap-2.5 text-left disabled:cursor-default">
                <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center border-2 ${poll.many ? 'rounded-md' : 'rounded-full'} ${on ? 'border-violet-600 bg-violet-600 text-snow' : own ? 'border-zinc-500' : 'border-zinc-400'}`} aria-hidden="true">{on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex justify-between gap-3 text-[14.5px] leading-snug"><span className="min-w-0 [overflow-wrap:anywhere]">{option}</span><span className="tabular-nums">{count(i)}</span></span>
                  <span className={`mt-1.5 block h-1.5 overflow-hidden rounded-full ${own ? 'bg-zinc-700' : 'bg-zinc-200'}`} aria-hidden="true"><span className="block h-full rounded-full bg-violet-500 transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(count(i) / most) * 100}%` }} /></span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" disabled={!people} onClick={onVotes} className={`mt-2.5 h-9 w-full cursor-pointer border-t text-[13.5px] font-semibold disabled:cursor-default ${own ? 'border-zinc-700 text-zinc-100' : 'border-zinc-200 text-black'} ${people ? '' : 'opacity-60'}`}>{people ? `View votes (${people})` : 'No votes yet'}</button>
    </div>
  );
};
