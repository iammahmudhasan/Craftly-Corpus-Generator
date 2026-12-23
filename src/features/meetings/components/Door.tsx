import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, LockKeyhole, Mic, MicOff, Video, VideoOff } from 'lucide-react';
import { PRIMARY } from '../../../components/formControls';
import { UserAvatar } from '../../../components/UserAvatar';
import { canCall } from '../../../lib/frameStreams';
import { startPoll } from '../../../lib/poll';
import { mediaProblem, openFor, useKeyState } from '../../chat';
import { dayText, timeText } from '../meetings.model';
import { openDoor } from '../meetings.navigation';
import { findMeeting } from '../meetings.service';
import type { MeetingDoor } from '../meetings.types';
import { cameraTrack, chosen } from '../room/devices';
import { enter } from '../room/session';
import { DevicePicker } from './DevicePicker';
import { Picture } from './meetUi';

const LOOK_MS = 10_000;

/** Before the meeting: how one looks and sounds, and who is there already. */
export const Door: React.FC<{ code: string; self: { name: string; avatarUrl: string | null } }> = ({ code, self }) => {
  const { status } = useKeyState();
  const [door, setDoor] = useState<MeetingDoor | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mic, setMicTrack] = useState<MediaStreamTrack | null>(null);
  const [cam, setCamTrack] = useState<MediaStreamTrack | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const kept = useRef<{ mic: MediaStreamTrack | null; cam: MediaStreamTrack | null }>({ mic: null, cam: null });
  kept.current = { mic, cam };

  useEffect(() => {
    let on = true;
    const look = async () => {
      try {
        const found = await findMeeting(code);
        if (on) (setDoor(found), setError(null));
        return true;
      } catch (err) {
        if (on) setError(err instanceof Error ? err.message : String(err));
        return false;
      }
    };
    const poll = startPoll(look, { every: () => [LOOK_MS, LOOK_MS] });
    return () => {
      on = false;
      poll.stop();
    };
  }, [code]);

  const openMic = useCallback(async () => {
    try {
      const { track } = await openFor('speaker', chosen('audioinput'));
      kept.current.mic?.stop();
      setMicTrack(track);
      setProblem(null);
      return true;
    } catch (err) {
      setProblem(mediaProblem(err, 'microphone'));
      setMicOn(false);
      return false;
    }
  }, []);
  // Asked for here, so nobody has to answer a question of the browser in front of the others.
  useEffect(() => {
    let on = true;
    void openMic().then(() => !on && kept.current.mic?.stop());
    return () => {
      on = false;
      kept.current.mic?.stop();
      kept.current.cam?.stop();
    };
  }, [openMic]);
  const turnCam = async (on: boolean) => {
    cam?.stop();
    setCamTrack(null);
    if (!on) return;
    try {
      setCamTrack(await cameraTrack(false));
      setProblem(null);
    } catch (err) {
      setProblem(mediaProblem(err, 'camera'));
    }
  };
  const join = () => {
    if (!door) return;
    kept.current = { mic: null, cam: null };
    void enter({ id: door.id, code: door.code, title: door.title, mic, cam, back: false, micOn }).catch((err: unknown) => setProblem(err instanceof Error ? err.message : String(err)));
    setMicTrack(null);
    setCamTrack(null);
    openDoor(null);
  };

  const may = door?.entry === 'in' || door?.entry === 'ask';
  const blocked = !canCall() ? 'This browser cannot lock sound and picture. Update it, or use Chrome.' : status === 'locked' ? 'Your chats are locked on this device. Open Chat and enter your recovery code first: the same keys protect meetings.' : null;
  const round = (on: boolean) => `grid h-12 w-12 cursor-pointer place-items-center rounded-full ${on ? 'bg-shade/60 text-snow hover:bg-shade/80' : 'bg-red-600 text-snow hover:bg-red-700'}`;
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <button type="button" onClick={() => openDoor(null)} className="flex h-10 cursor-pointer items-center gap-2 text-[14px] font-medium text-black"><ArrowLeft className="h-5 w-5" aria-hidden="true" />Meetings</button>
      {error && !door ? <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-[14px] text-red-700">{error}</p> : (
        <div className="grid items-center gap-6 lg:grid-cols-[3fr_2fr]">
          <div className="theme-fixed relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-3xl bg-ink sm:aspect-video">
            {cam ? <Picture track={cam} mirror label="Your camera" /> : <UserAvatar name={self.name} avatarUrl={self.avatarUrl} size="xl" className="!h-24 !w-24 !text-[32px]" />}
            <div className="absolute inset-x-0 bottom-4 flex justify-center gap-3">
              <button type="button" aria-label={micOn ? 'Mute' : 'Unmute'} aria-pressed={!micOn} onClick={() => (mic ? setMicOn(!micOn) : void openMic().then(setMicOn))} className={round(micOn)}>{micOn ? <Mic className="h-[22px] w-[22px]" aria-hidden="true" /> : <MicOff className="h-[22px] w-[22px]" aria-hidden="true" />}</button>
              <button type="button" aria-label={cam ? 'Turn the camera off' : 'Turn the camera on'} aria-pressed={cam !== null} onClick={() => void turnCam(!cam)} className={round(cam !== null)}>{cam ? <Video className="h-[22px] w-[22px]" aria-hidden="true" /> : <VideoOff className="h-[22px] w-[22px]" aria-hidden="true" />}</button>
            </div>
          </div>
          <div className="space-y-4">
            <div>
              <h1 className="text-[24px] font-bold leading-tight text-black">{door?.title ?? 'Opening…'}</h1>
              {door && <p className="mt-1 text-[14px] text-zinc-600">{door.planned ? `${dayText(door.starts_at)}, ${timeText(door.starts_at)}, by ${door.by}` : `Started by ${door.by}`}</p>}
            </div>
            {door && door.here.length > 0 && (
              <div className="flex items-center gap-2.5 text-[14px] text-zinc-700">
                <span className="flex -space-x-2">{door.here.slice(0, 4).map((p) => <span key={p.id} className="rounded-full ring-2 ring-white"><UserAvatar name={p.name} avatarUrl={p.avatar_url} size="md" /></span>)}</span>
                {door.here.length === 1 ? `${door.here[0].name} is in it` : `${door.here.length} are in it`}
              </div>
            )}
            {(problem || blocked) && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-[13px] leading-relaxed text-red-700">{blocked ?? problem}</p>}
            {may ? <button type="button" onClick={join} disabled={blocked !== null || status !== 'ready'} className={PRIMARY}>{door.entry === 'ask' ? 'Ask to join' : 'Join now'}</button> : door && (
              <p className="rounded-xl bg-zinc-100 px-4 py-3 text-[14px] text-black">{door.entry === 'ended' ? 'This meeting has ended.' : door.entry === 'locked' ? 'The host has locked this meeting.' : 'The door opens 15 minutes before the meeting. Keep this page open.'}</p>
            )}
            <p className="flex items-center gap-2 text-[13px] text-zinc-600"><LockKeyhole className="h-4 w-4 shrink-0 text-violet-700" aria-hidden="true" />End-to-end encrypted. Not even the server can listen.</p>
            <DevicePicker onChange={(kind) => void (kind === 'audioinput' ? openMic() : kind === 'videoinput' && cam ? turnCam(true) : undefined)} />
          </div>
        </div>
      )}
    </div>
  );
};
