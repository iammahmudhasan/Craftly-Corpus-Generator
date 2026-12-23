import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Lock, Mic, MicOff, PhoneOff, SwitchCamera, Video, VideoOff } from 'lucide-react';
import { UserAvatar } from '../../../../components/UserAvatar';
import { seconds } from '../../chat.model';
import type { CallNow, CallPerson, Remote } from '../calls.types';
import { setCamera, setMicrophone } from '../callMedia';
import { hangUp } from '../callSession';
import { ring } from '../tones';

const Picture: React.FC<{ stream: MediaStream; mirror?: boolean; className: string }> = ({ stream, mirror, className }) => {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  // The sound comes from its own element, so it goes on while the picture is hidden.
  return <video ref={ref} autoPlay playsInline muted className={`${className} ${mirror ? '-scale-x-100' : ''}`} />;
};
const Sound: React.FC<{ stream: MediaStream }> = ({ stream }) => {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    // Some browsers let sound begin only after a tap.
    const play = () => void (el.paused && el.play().catch(() => undefined));
    play();
    document.addEventListener('pointerup', play);
    return () => document.removeEventListener('pointerup', play);
  }, [stream]);
  return <audio ref={ref} autoPlay />;
};

const Clock: React.FC<{ since: number }> = ({ since }) => {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  return <span className="tabular-nums" role="timer">{seconds((Date.now() - since) / 1000)}</span>;
};

/** True when something has lasted for some seconds. */
function useSlow(on: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!on) return setSlow(false);
    const timer = window.setTimeout(() => setSlow(true), 6_000);
    return () => window.clearTimeout(timer);
  }, [on]);
  return slow;
}

const Tile: React.FC<{ remote: Remote; person?: CallPerson; alone: boolean }> = ({ remote, person, alone }) => {
  const name = person?.name ?? 'Member';
  const seen = remote.cam && remote.link !== 'connecting';
  return (
    <div className={`relative flex min-h-0 min-w-0 items-center justify-center overflow-hidden ${alone ? '' : 'rounded-2xl bg-[#1F2C34]'}`}>
      {seen ? <Picture stream={remote.stream} className={`h-full w-full ${alone ? 'object-contain' : 'object-cover'}`} /> : (
        <span className="flex flex-col items-center gap-4"><UserAvatar name={name} avatarUrl={person?.avatar_url} size="xl" />{alone && <span className="text-center"><span className="block text-[24px] font-semibold">{name}</span><span className="mt-1 block text-[14px] text-zinc-300">{person?.title}</span></span>}</span>
      )}
      {(!alone || !remote.mic || remote.link === 'lost') && (
        <span className="absolute bottom-3 left-3 flex max-w-[90%] items-center gap-1.5 rounded-full bg-black/55 px-3 py-1 text-[13px]">
          {!remote.mic && <MicOff className="h-3.5 w-3.5 shrink-0" aria-label="Microphone off" />}
          <span className="truncate">{name}{remote.link === 'lost' ? ', reconnecting…' : ''}</span>
        </span>
      )}
    </div>
  );
};

const Control: React.FC<{ label: string; pressed?: boolean; danger?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }> = ({ label, pressed, danger, disabled, onClick, children }) => (
  <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-pressed={pressed} className={`grid h-14 w-14 cursor-pointer place-items-center rounded-full disabled:cursor-default disabled:opacity-50 ${danger ? 'bg-red-600 text-white hover:bg-red-700' : pressed ? 'bg-white text-black' : 'bg-white/15 text-white hover:bg-white/25'}`}>{children}</button>
);

function statusText(now: CallNow): string {
  if (now.stage === 'ended') return now.notice ?? 'Call ended';
  // "Ringing" only when a device of theirs really rings.
  if (!now.view?.answered) return now.view?.people.some((p) => p.rang && p.state === 'ringing') ? 'Ringing…' : 'Calling…';
  return 'Waiting for the others…';
}

const COLUMNS = ['', 'grid-cols-1', 'grid-cols-1 sm:grid-cols-2', 'grid-cols-2', 'grid-cols-2', 'grid-cols-2 lg:grid-cols-3', 'grid-cols-2 lg:grid-cols-3', 'grid-cols-2 lg:grid-cols-4'];

/** The call this page is in: over the whole screen, or as a bar while its owner does something else. */
export const CallScreen: React.FC<{ now: CallNow; userId: string }> = ({ now, userId }) => {
  const [small, setSmall] = useState(false);
  const people = now.view?.people.filter((p) => p.user_id !== userId) ?? [];
  const personOf = (id: string) => people.find((p) => p.user_id === id);
  const title = now.view?.group_name ?? people[0]?.name ?? now.to.name;
  const ended = now.stage === 'ended';
  const calling = now.stage === 'waiting' && !now.view?.answered && now.view?.started_by === userId;
  const ringing = calling && now.view?.people.some((p) => p.rang && p.state === 'ringing') === true;
  const slow = useSlow(now.remotes.length > 0 && now.remotes.every((r) => r.link !== 'open'));
  useEffect(() => (ringing ? ring('outgoing') : undefined), [ringing]);
  const sounds = now.remotes.map((r) => <Sound key={r.device} stream={r.stream} />);
  const status = now.stage === 'connected' && now.since ? <><Clock since={now.since} />{slow && <span>Weak connection</span>}</> : statusText(now);

  if (small && !ended) {
    return (
      <>
        {sounds}
        <div className="fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[80] mx-auto flex h-14 max-w-sm items-center gap-2 rounded-full bg-[#0B141A] pl-5 pr-2 text-white shadow-xl">
          <button type="button" onClick={() => setSmall(false)} className="min-w-0 flex-1 cursor-pointer text-left"><span className="block truncate text-[14px] font-semibold">{title}</span><span className="block text-[12.5px] text-green-300">{status}. Back to the call</span></button>
          <button type="button" onClick={hangUp} aria-label="Hang up" className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full bg-red-600 hover:bg-red-700"><PhoneOff className="h-5 w-5" aria-hidden="true" /></button>
        </div>
      </>
    );
  }
  const alone = now.remotes.length === 1;
  return (
    <div role="dialog" aria-modal="true" aria-label={`Call with ${title}`} className="fixed inset-0 z-[80] flex flex-col bg-[#0B141A] text-white">
      {sounds}
      <header className="flex shrink-0 items-center gap-2 px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" onClick={() => setSmall(true)} disabled={ended} aria-label="Make the call small" className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-white/10"><ChevronDown className="h-6 w-6" aria-hidden="true" /></button>
        <div className="min-w-0 flex-1 text-center"><p className="truncate text-[16px] font-semibold">{title}</p><p className="flex items-center justify-center gap-1.5 text-[13px] text-zinc-300" role="status"><Lock className="h-3 w-3" aria-label="End-to-end encrypted" />{status}</p></div>
        <span className="w-11 shrink-0" />
      </header>
      <div className="relative min-h-0 flex-1 px-3">
        {now.remotes.length ? (
          <div className={`grid h-full auto-rows-fr gap-2 ${COLUMNS[now.remotes.length] ?? 'grid-cols-2 lg:grid-cols-4'}`}>
            {now.remotes.map((r) => <Tile key={r.device} remote={r} person={personOf(r.userId)} alone={alone} />)}
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-5 text-center">
            <span className={calling ? 'animate-pulse motion-reduce:animate-none' : ''}><UserAvatar name={title || 'Member'} avatarUrl={now.view?.group_name ? null : people[0]?.avatar_url} size="xl" /></span>
            <p><span className="block text-[24px] font-semibold">{title}</span>{!now.view?.group_name && <span className="mt-1 block text-[14px] text-zinc-300">{people[0]?.title ?? now.to.title}</span>}</p>
          </div>
        )}
        {now.cam && !ended && <Picture stream={now.local} mirror={!now.back} className="absolute bottom-3 right-3 aspect-[3/4] w-[104px] rounded-xl bg-black object-cover shadow-lg sm:aspect-video sm:w-56" />}
      </div>
      {!ended && now.notice && <p role="alert" className="mx-auto mt-3 max-w-md rounded-lg bg-white/10 px-4 py-2 text-center text-[13.5px]">{now.notice}</p>}
      <footer className="flex shrink-0 items-center justify-center gap-4 px-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-5">
        {!ended && (
          <>
            {now.cam && navigator.maxTouchPoints > 0 && <Control label="Other camera" onClick={() => void setCamera(true, !now.back)}><SwitchCamera className="h-6 w-6" aria-hidden="true" /></Control>}
            <Control label={now.cam ? 'Turn the camera off' : 'Turn the camera on'} pressed={now.cam} onClick={() => void setCamera(!now.cam)}>{now.cam ? <Video className="h-6 w-6" aria-hidden="true" /> : <VideoOff className="h-6 w-6" aria-hidden="true" />}</Control>
            <Control label={now.mic ? 'Mute' : 'Unmute'} pressed={!now.mic} onClick={() => setMicrophone(!now.mic)}>{now.mic ? <Mic className="h-6 w-6" aria-hidden="true" /> : <MicOff className="h-6 w-6" aria-hidden="true" />}</Control>
            <Control label="Hang up" danger onClick={hangUp}><PhoneOff className="h-6 w-6" aria-hidden="true" /></Control>
          </>
        )}
      </footer>
    </div>
  );
};
