import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, LockKeyhole, Mic, MicOff, MonitorUp, MonitorX, PhoneOff, SwitchCamera, Video, VideoOff, Volume2 } from 'lucide-react';
import { useNoZoom } from '../../../../lib/noZoom';
import { canShareScreen } from '../../../../lib/screen';
import { seconds } from '../../chat.model';
import type { CallNow, CallPerson, Remote } from '../calls.types';
import { hearOn, setCamera, setMicrophone, shareScreen, stopScreen } from '../callMedia';
import { hangUp } from '../callSession';
import { ring } from '../tones';
import { CallAvatar, Control, Picture } from './callUi';
import { SharedScreen, SharingNow } from './SharedScreen';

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

const Person: React.FC<{ name: string; title?: string | null; url?: string | null; status: React.ReactNode; waves?: boolean }> = ({ name, title, url, status, waves }) => (
  <div className="flex h-full flex-col items-center justify-center pb-6 text-center">
    <CallAvatar name={name || 'Member'} url={url} waves={waves} />
    <p className="mt-11 text-[27px] font-bold leading-tight">{name}</p>
    {title && <p className="mt-1.5 text-[15px] text-zinc-300">{title}</p>}
    <p className="mt-5 flex items-center gap-2 text-[19px] font-semibold" role="status">{status}</p>
  </div>
);

const Tile: React.FC<{ remote: Remote; person?: CallPerson; alone: boolean; status: React.ReactNode }> = ({ remote, person, alone, status }) => {
  const name = person?.name ?? 'Member';
  const seen = remote.cam && remote.link !== 'connecting';
  if (seen && remote.screen) return <SharedScreen stream={remote.stream} name={name} />;
  return (
    <div className={`relative flex min-h-0 min-w-0 items-center justify-center overflow-hidden ${alone ? '' : 'rounded-2xl bg-zinc-900'}`}>
      {seen ? <Picture stream={remote.stream} className={`h-full w-full ${alone ? 'object-contain' : 'object-cover'}`} /> : (
        alone ? <Person name={name} title={person?.title} url={person?.avatar_url} status={status} /> : <CallAvatar name={name} url={person?.avatar_url} />
      )}
      {(!alone || !remote.mic || remote.link === 'lost') && (
        <span className="absolute bottom-3 left-3 flex max-w-[90%] items-center gap-1.5 rounded-full bg-shade/55 px-3 py-1 text-[13px]">
          {!remote.mic && <MicOff className="h-3.5 w-3.5 shrink-0" aria-label="Microphone off" />}
          <span className="truncate">{name}{remote.link === 'lost' ? ', reconnecting…' : ''}</span>
        </span>
      )}
    </div>
  );
};

/** A page cannot feel the ear as a phone app does. After some quiet seconds the buttons go away, so a cheek cannot hang up. */
function useAtEar(on: boolean): [boolean, () => void] {
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    if (!on || covered) return on ? undefined : setCovered(false);
    let timer: number;
    const again = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setCovered(true), 8_000);
    };
    again();
    window.addEventListener('pointerdown', again);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', again);
    };
  }, [on, covered]);
  return [on && covered, () => setCovered(false)];
}
const EarCover: React.FC<{ status: React.ReactNode; title: string; onWake: () => void }> = ({ status, title, onWake }) => (
  <button type="button" onDoubleClick={onWake} onKeyDown={(e) => e.key === 'Enter' && onWake()} aria-label="Show the call buttons" className="theme-fixed fixed inset-0 z-[80] flex cursor-pointer touch-manipulation select-none flex-col items-center justify-center gap-1 bg-black text-[15px] text-zinc-500">
    <span>{title}</span><span className="flex gap-2">{status}</span><span className="mt-6 text-[13px]">Tap twice for the buttons</span>
  </button>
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
  useNoZoom(!small);
  const people = now.view?.people.filter((p) => p.user_id !== userId) ?? [];
  const personOf = (id: string) => people.find((p) => p.user_id === id);
  const title = now.view?.group_name ?? people[0]?.name ?? now.to.name;
  const ended = now.stage === 'ended';
  const calling = now.stage === 'waiting' && !now.view?.answered && now.view?.started_by === userId;
  const ringing = calling && now.view?.people.some((p) => p.rang && p.state === 'ringing') === true;
  const slow = useSlow(now.remotes.length > 0 && now.remotes.every((r) => r.link !== 'open'));
  useEffect(() => (ringing ? ring('outgoing') : undefined), [ringing]);
  const sounds = now.audible && now.remotes.map((r) => <Sound key={r.device} stream={r.stream} />);
  const status = now.stage === 'connected' && now.since ? <><Clock since={now.since} />{slow && <span>Weak connection</span>}</> : statusText(now);

  const [atEar, wake] = useAtEar(now.ear && now.stage === 'connected' && !small && !now.cam && !now.remotes.some((r) => r.cam));

  if (small && !ended) {
    return (
      <>
        {sounds}
        <div className="theme-fixed fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[80] mx-auto flex h-14 max-w-sm items-center gap-2 rounded-full bg-ink pl-5 pr-2 text-white shadow-xl">
          <button type="button" onClick={() => setSmall(false)} className="min-w-0 flex-1 cursor-pointer text-left"><span className="block truncate text-[14px] font-semibold">{title}</span><span className="block text-[12.5px] text-zinc-300">{now.screen ? 'You are sharing your screen' : status}. Back to the call</span></button>
          <button type="button" onClick={hangUp} aria-label="Hang up" className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full bg-red-600 hover:bg-red-700"><PhoneOff className="h-5 w-5" aria-hidden="true" /></button>
        </div>
      </>
    );
  }
  const alone = now.remotes.length === 1;
  // With one face without a picture the name stands in the middle; otherwise it is on top.
  const faces = now.remotes.length > 1 || now.remotes.some((r) => r.cam && r.link !== 'connecting');
  const shown = alone ? undefined : now.remotes.find((r) => r.screen && r.link !== 'connecting');
  const tile = (r: Remote) => <Tile key={r.device} remote={r} person={personOf(r.userId)} alone={alone} status={status} />;
  const own = (place: string) => now.cam && !ended && <Picture stream={now.local} mirror={!now.back} className={`bg-black object-cover ${place}`} />;
  if (atEar) return <>{sounds}<EarCover status={status} title={title} onWake={wake} /></>;
  return (
    <div role="dialog" aria-modal="true" aria-label={`Call with ${title}`} className="theme-fixed fixed inset-0 z-[80] flex flex-col bg-ink text-white">
      {sounds}
      <header className="flex shrink-0 items-center gap-2 px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" onClick={() => setSmall(true)} disabled={ended} aria-label="Make the call small" className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-white/10"><ChevronDown className="h-6 w-6" aria-hidden="true" /></button>
        <div className="min-w-0 flex-1 text-center">
          {faces && <p className="truncate text-[16px] font-semibold">{title}</p>}
          <p className="flex items-center justify-center gap-1.5 text-[12.5px] text-zinc-300"><LockKeyhole className="h-3 w-3" aria-hidden="true" />{faces ? <span role="status">{status}</span> : 'End-to-end encrypted'}</p>
        </div>
        <span className="w-11 shrink-0" />
      </header>
      <div className="relative min-h-0 flex-1 px-3">
        {shown ? (
          <div className="flex h-full flex-col gap-2">
            <div className="min-h-0 flex-1">{tile(shown)}</div>
            <div className="flex h-24 shrink-0 gap-2 overflow-x-auto sm:h-32">{now.remotes.filter((r) => r !== shown).map((r) => <div key={r.device} className="grid w-32 shrink-0 sm:w-52">{tile(r)}</div>)}{own('w-20 shrink-0 rounded-2xl sm:w-52')}</div>
          </div>
        ) : now.remotes.length ? (
          <div className={`grid h-full auto-rows-fr gap-2 ${COLUMNS[now.remotes.length] ?? 'grid-cols-2 lg:grid-cols-4'}`}>
            {now.remotes.map(tile)}
          </div>
        ) : (
          <Person name={title} title={now.view?.group_name ? null : (people[0]?.title ?? now.to.title)} url={now.view?.group_name ? null : people[0]?.avatar_url} status={status} waves={calling} />
        )}
        {!shown && own('absolute bottom-3 right-3 aspect-[3/4] w-[104px] rounded-xl shadow-lg sm:aspect-video sm:w-56')}
      </div>
      {!ended && now.screen && <SharingNow onStop={() => void stopScreen()} />}
      {!ended && now.notice && <p role="alert" className="mx-auto mt-3 max-w-md rounded-lg bg-white/10 px-4 py-2 text-center text-[13.5px]">{now.notice}</p>}
      <footer className="shrink-0 px-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
        {!ended && (
          <div className="mx-auto flex max-w-md justify-around rounded-[28px] bg-zinc-900 px-1 pb-3 pt-4">
            {now.route && <Control label={now.route === 'speaker' ? 'Turn the speaker off' : 'Turn the speaker on'} name="Speaker" look={now.route === 'speaker' ? 'on' : 'off'} pressed={now.route === 'speaker'} onClick={() => void hearOn(now.route === 'speaker' ? 'quiet' : 'speaker')}><Volume2 className="h-6 w-6" aria-hidden="true" /></Control>}
            {now.cam && navigator.maxTouchPoints > 0 && <Control label="Other camera" name="Flip" onClick={() => void setCamera(true, !now.back)}><SwitchCamera className="h-6 w-6" aria-hidden="true" /></Control>}
            <Control label={now.cam ? 'Turn the camera off' : 'Turn the camera on'} name="Camera" look={now.cam ? 'on' : 'off'} pressed={now.cam} onClick={() => void setCamera(!now.cam)}>{now.cam ? <Video className="h-6 w-6" aria-hidden="true" /> : <VideoOff className="h-6 w-6" aria-hidden="true" />}</Control>
            {canShareScreen() && <Control label={now.screen ? 'Stop sharing the screen' : 'Share the screen'} name="Share" look={now.screen ? 'on' : 'off'} pressed={now.screen} onClick={() => void (now.screen ? stopScreen() : shareScreen())}>{now.screen ? <MonitorX className="h-6 w-6" aria-hidden="true" /> : <MonitorUp className="h-6 w-6" aria-hidden="true" />}</Control>}
            <Control label={now.mic ? 'Mute' : 'Unmute'} look={now.mic ? 'off' : 'on'} pressed={!now.mic} onClick={() => setMicrophone(!now.mic)}>{now.mic ? <Mic className="h-6 w-6" aria-hidden="true" /> : <MicOff className="h-6 w-6" aria-hidden="true" />}</Control>
            <Control label="Hang up" name="End" look="end" onClick={hangUp}><PhoneOff className="h-6 w-6" aria-hidden="true" /></Control>
          </div>
        )}
      </footer>
    </div>
  );
};
