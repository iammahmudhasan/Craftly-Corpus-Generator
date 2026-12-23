import React from 'react';
import { Phone, PhoneMissed, Video, VideoOff } from 'lucide-react';
import { clock, type PastCall } from '../../chat.model';
import { canCall } from '../peer';

/** A call that is over, on the side of whoever made it. A missed one can be tapped to call back. */
export const CallCard: React.FC<{ call: PastCall; own: boolean; by: string | null; at: string; onCall?: () => void }> = ({ call, own, by, at, onCall }) => {
  const missed = !call.length && !own;
  const Icon = call.video ? (call.length ? Video : VideoOff) : call.length ? Phone : PhoneMissed;
  const type = call.video ? 'video call' : 'voice call';
  const again = missed && onCall && canCall();
  return (
    <div className={`mt-2.5 flex px-3 sm:px-[5%] ${own ? 'justify-end' : 'justify-start'}`}>
      <button type="button" onClick={onCall} disabled={!again} className={`flex min-w-56 max-w-[82%] items-center gap-3 rounded-2xl p-2.5 pr-4 text-left ${again ? 'cursor-pointer' : ''} ${own ? 'rounded-br-[5px] bg-[#09090B] text-white' : 'rounded-bl-[5px] border border-zinc-200 bg-white text-black'}`}>
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${missed ? 'bg-red-100 text-red-700' : own ? 'bg-zinc-800 text-white' : 'bg-zinc-100 text-black'}`}><Icon className="h-5 w-5" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1">
          {by && <span className="block truncate text-[12.5px] font-semibold text-zinc-700">{by}</span>}
          <span className="block text-[14.5px] font-semibold">{missed ? `Missed ${type}` : type[0].toUpperCase() + type.slice(1)}</span>
          <span className={`flex justify-between gap-4 text-[12.5px] tabular-nums ${own ? 'text-zinc-300' : 'text-zinc-600'}`}><span>{call.length ?? (own ? 'No answer' : again ? 'Tap to call back' : 'No answer')}</span><span>{clock(at)}</span></span>
        </span>
      </button>
    </div>
  );
};
