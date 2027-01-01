import React, { useEffect, useState } from 'react';
import { Phone, PhoneOff, Video } from 'lucide-react';
import { declineCall } from '../calls.service';
import { lookForCalls, useCallWatch, useMyCalls } from '../calls.controller';
import { answerCall, hangUp } from '../callSession';
import { useCallNow } from '../callStore';
import type { CallView } from '../calls.types';
import { canCall } from '../../../../lib/frameStreams';
import { ring } from '../tones';
import { CallAvatar, Control } from './callUi';
import { CallScreen } from './CallScreen';
import { ModalBox } from '../../../../components/ModalBox';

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
    <ModalBox role="alertdialog" aria-label={`Incoming ${type} from ${name}`} className="theme-fixed fixed inset-0 z-[90] flex flex-col items-center justify-between bg-ink px-6 pb-[max(3rem,env(safe-area-inset-bottom))] pt-[max(5rem,env(safe-area-inset-top))] text-white sm:inset-auto sm:right-6 sm:top-6 sm:w-[360px] sm:gap-8 sm:rounded-3xl sm:pb-8 sm:pt-7 sm:shadow-2xl">
      <div className="flex flex-col items-center text-center">
        <p className="text-[15px] font-medium text-zinc-300">Incoming {type}{call.group_name ? ` in ${call.group_name}` : ''}</p>
        <span className="mt-14 sm:mt-10"><CallAvatar name={name} url={caller?.avatar_url} waves /></span>
        <p className="mt-12 text-[27px] font-bold leading-tight">{name}</p>
        {caller?.title && <p className="mt-1 text-[15px] text-zinc-300">{caller.title}</p>}
        {!canCall() && <p className="mt-4 text-[14px] text-amber-200">Update this browser to answer encrypted calls.</p>}
      </div>
      <div className="flex w-full items-start justify-evenly">
        <Control large look="end" label="Decline" onClick={onDecline}><PhoneOff className="h-7 w-7" aria-hidden="true" /></Control>
        {canCall() && call.video && <Control large label="Voice only" onClick={() => answer(false)}><Phone className="h-7 w-7" aria-hidden="true" /></Control>}
        {canCall() && <Control large look="on" label={busy ? 'End and answer' : 'Answer'} onClick={() => answer(call.video)}>{call.video ? <Video className="h-7 w-7" aria-hidden="true" /> : <Phone className="h-7 w-7" aria-hidden="true" />}</Control>}
      </div>
    </ModalBox>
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
