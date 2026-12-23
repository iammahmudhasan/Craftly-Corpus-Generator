import React, { useEffect, useState } from 'react';
import { Video, X } from 'lucide-react';
import { onSignal } from '../../../lib/live';
import { useKeyState } from '../../chat';
import { openDoor, useDoorCode } from '../meetings.navigation';
import { useRoom } from '../room/roomStore';
import { leave } from '../room/session';
import { MeetingRoom } from './MeetingRoom';
import { RecordingCard } from './RecordingCard';

interface Begun {
  code: string;
  title: string;
  by: string;
}
const SHOWN_MS = 60_000;

/** On every page: the meeting somebody is in, and that one they are invited to has begun. */
export const MeetingCenter: React.FC<{ userId: string }> = ({ userId }) => {
  const room = useRoom();
  const { status } = useKeyState();
  const code = useDoorCode();
  const [begun, setBegun] = useState<Begun | null>(null);
  useEffect(() => onSignal('meet', (s) => s.begun && setBegun(s.begun as Begun)), []);
  useEffect(() => {
    if (!begun) return;
    const timer = window.setTimeout(() => setBegun(null), SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [begun]);
  // Signing out ends it.
  useEffect(() => leave, []);
  return (
    <>
      {room && <MeetingRoom room={room} />}
      <RecordingCard userId={userId} inMeeting={room !== null && !room.small} />
      {begun && begun.code !== room?.code && begun.code !== code && status === 'ready' && (
        <div role="alert" className="theme-fixed fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[70] mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-ink py-3 pl-4 pr-2 text-white shadow-2xl sm:left-auto sm:right-6 sm:mx-0">
          <Video className="h-5 w-5 shrink-0" aria-hidden="true" />
          <p className="min-w-0 flex-1"><span className="block truncate text-[14px] font-semibold">{begun.title}</span><span className="block truncate text-[12.5px] text-zinc-300">{begun.by} started the meeting</span></p>
          <button type="button" onClick={() => (setBegun(null), openDoor(begun.code))} className="h-9 cursor-pointer rounded-lg bg-white px-4 text-[13px] font-semibold text-black hover:bg-zinc-200">Join</button>
          <button type="button" onClick={() => setBegun(null)} aria-label="Not now" className="grid h-9 w-9 cursor-pointer place-items-center rounded-full hover:bg-zinc-800"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
      )}
    </>
  );
};
