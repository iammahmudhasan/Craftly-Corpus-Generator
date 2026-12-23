import React from 'react';
import { Phone, PhoneMissed, Video, VideoOff } from 'lucide-react';
import { clock, type PastCall } from '../../chat.model';
import { canCall } from '../../../../lib/frameStreams';

/** A call that is over, on the side of whoever made it. One that nobody answered is red. A missed one can be tapped to call back. */
export const CallCard: React.FC<{ id: string; call: PastCall; own: boolean; by: string | null; at: string; onCall?: () => void }> = ({ id, call, own, by, at, onCall }) => {
  const missed = !call.length && !own;
  const Icon = call.video ? (call.length ? Video : VideoOff) : call.length ? Phone : PhoneMissed;
  const type = call.video ? 'video call' : 'voice call';
  const again = missed && onCall && canCall();
  return (
    <div id={`message-${id}`} data-own={own} className={`mt-2.5 flex px-3 sm:px-[5%] ${own ? 'justify-end' : 'justify-start'}`}>
      <button type="button" onClick={onCall} disabled={!again} className={`flex min-w-56 max-w-[82%] items-center gap-3 rounded-[14px] px-3 py-2.5 text-left ${again ? 'cursor-pointer' : ''} ${own ? 'theme-fixed rounded-br-[4px] bg-ink dark:bg-[#2d2d33] text-white' : 'rounded-bl-[4px] border border-zinc-200 bg-white text-black'}`}>
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${!call.length ? (own ? 'bg-red-600 text-white' : 'bg-red-100 text-red-700') : own ? 'bg-zinc-800 text-violet-300' : 'bg-zinc-100 text-black'}`}><Icon className="h-5 w-5" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1">
          {by && <span className="block truncate text-[12.5px] font-semibold text-zinc-700">{by}</span>}
          <span className="block text-[15px] font-semibold">{missed ? `Missed ${type}` : type[0].toUpperCase() + type.slice(1)}</span>
          <span className={`flex justify-between gap-4 text-[13px] tabular-nums ${own ? 'text-zinc-300' : 'text-zinc-600'}`}><span className={own && !call.length ? 'text-red-300' : ''}>{call.length ?? (own ? 'No answer' : again ? 'Tap to call back' : 'No answer')}</span><span>{clock(at)}</span></span>
        </span>
      </button>
    </div>
  );
};
