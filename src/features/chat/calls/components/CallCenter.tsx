import React, { useEffect, useState } from 'react';
import { Phone, PhoneOff, Video } from 'lucide-react';
import { UserAvatar } from '../../../../components/UserAvatar';
import { declineCall } from '../calls.service';
import { lookForCalls, useCallWatch, useMyCalls } from '../calls.controller';
import { answerCall, hangUp } from '../callSession';
import { useCallNow } from '../callStore';
import type { CallView } from '../calls.types';
import { canCall } from '../peer';
import { ring } from '../tones';
import { CallScreen } from './CallScreen';

const Round: React.FC<{ label: string; color: string; onClick: () => void; children: React.ReactNode }> = ({ label, color, onClick, children }) => (
  <button type="button" onClick={onClick} className="flex w-24 cursor-pointer flex-col items-center gap-2 text-[13px] text-zinc-200">
    <span className={`grid h-16 w-16 place-items-center rounded-full text-white ${color}`}>{children}</span>
    {label}
  </button>
);

const Incoming: React.FC<{ call: CallView; busy: boolean; onDecline: () => void }> = ({ call, busy, onDecline }) => {
  const caller = call.people.find((p) => p.user_id === call.started_by);
  const name = caller?.name ?? 'Somebody';
  const type = call.video ? 'video call' : 'voice call';
  useEffect(() => ring('incoming'), []);
  const answer = (video: boolean) => {
    if (busy) hangUp();
    void answerCall(call, video);
  };
  return (
    <div role="alertdialog" aria-modal="true" aria-label={`Incoming ${type} from ${name}`} className="fixed inset-0 z-[90] flex flex-col items-center justify-between bg-[#0B141A] px-6 pb-[max(3rem,env(safe-area-inset-bottom))] pt-[max(5rem,env(safe-area-inset-top))] text-white sm:inset-auto sm:right-6 sm:top-6 sm:w-[360px] sm:gap-8 sm:rounded-3xl sm:py-8 sm:shadow-2xl">
      <div className="flex flex-col items-center text-center">
        <UserAvatar name={name} avatarUrl={caller?.avatar_url} size="xl" />
        <p className="mt-5 text-[24px] font-semibold leading-tight">{name}</p>
        {caller?.title && <p className="mt-1 text-[14px] text-zinc-300">{caller.title}</p>}
        <p className="mt-3 text-[15px] text-zinc-100">Incoming {type}{call.group_name ? ` in ${call.group_name}` : ''}</p>
        {!canCall() && <p className="mt-4 text-[14px] text-amber-200">Update this browser to answer encrypted calls.</p>}
      </div>
      <div className="flex w-full items-start justify-evenly">
        <Round label="Decline" color="bg-red-600 hover:bg-red-700" onClick={onDecline}><PhoneOff className="h-7 w-7" aria-hidden="true" /></Round>
        {canCall() && call.video && <Round label="Voice only" color="bg-white/20 hover:bg-white/30" onClick={() => answer(false)}><Phone className="h-7 w-7" aria-hidden="true" /></Round>}
        {canCall() && <Round label={busy ? 'End and answer' : 'Answer'} color="bg-green-600 hover:bg-green-700" onClick={() => answer(call.video)}>{call.video ? <Video className="h-7 w-7" aria-hidden="true" /> : <Phone className="h-7 w-7" aria-hidden="true" />}</Round>}
      </div>
    </div>
  );
};

/** Calls, on whatever page of the workspace somebody is. */
export const CallCenter: React.FC<{ userId: string }> = ({ userId }) => {
  useCallWatch(userId);
  const calls = useMyCalls();
  const now = useCallNow();
  const [declined, setDeclined] = useState<string[]>([]);
  const incoming = calls.find((c) => c.rings && c.id !== now?.view?.id && !declined.includes(c.id) && c.people.some((p) => p.user_id === userId && p.state === 'ringing'));
  return (
    <>
      {now && <CallScreen now={now} userId={userId} />}
      {incoming && (
        <Incoming
          key={incoming.id}
          call={incoming}
          busy={now !== null && now.stage !== 'ended'}
          onDecline={() => {
            setDeclined((d) => [...d, incoming.id]);
            declineCall(incoming.id).then(lookForCalls, () => undefined);
          }}
        />
      )}
    </>
  );
};
