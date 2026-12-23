import React from 'react';
import { Phone, Video } from 'lucide-react';
import { useMyCalls } from '../calls.controller';
import { answerCall, beginCall } from '../callSession';
import { useCallNow } from '../callStore';
import { canCall } from '../../../../lib/frameStreams';

/** Voice and video call, at the top of a private chat or a group. */
export const CallButtons: React.FC<{ unitKey: string; name: string; title: string | null; ready: boolean }> = ({ unitKey, name, title, ready }) => {
  const busy = useCallNow();
  const why = !canCall() ? 'Update this browser to make encrypted calls' : !ready ? `${name} has not opened the workspace since chats are encrypted` : busy && busy.stage !== 'ended' ? 'You are in a call' : null;
  return (
    <span className="flex shrink-0">
      {[{ video: true, label: 'Video call', Icon: Video }, { video: false, label: 'Voice call', Icon: Phone }].map(({ video, label, Icon }) => (
        <button key={label} type="button" disabled={why !== null} onClick={() => void beginCall(unitKey, { name, title }, video)} aria-label={label} title={why ?? label} className="grid h-11 w-11 cursor-pointer place-items-center rounded-full text-zinc-800 hover:bg-zinc-100 disabled:cursor-default disabled:text-zinc-400 disabled:hover:bg-transparent">
          <Icon className="h-[21px] w-[21px]" aria-hidden="true" />
        </button>
      ))}
    </span>
  );
};

/** A call that goes on in this chat without this person. */
export const JoinCallBar: React.FC<{ unitKey: string }> = ({ unitKey }) => {
  const call = useMyCalls().find((c) => c.unit_key === unitKey);
  const mine = useCallNow();
  const inside = call?.people.filter((p) => p.state === 'in') ?? [];
  if (!call || !inside.length || (mine && mine.stage !== 'ended') || !canCall()) return null;
  return (
    <button type="button" onClick={() => void answerCall(call, call.video)} className="flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-2 bg-ink px-4 py-2 text-[14px] font-semibold text-white hover:bg-zinc-800">
      {call.video ? <Video className="h-4 w-4" aria-hidden="true" /> : <Phone className="h-4 w-4" aria-hidden="true" />}
      Join the call ({inside.length} in it)
    </button>
  );
};
