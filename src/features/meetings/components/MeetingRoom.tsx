import React, { useEffect, useState } from 'react';
import { ChevronDown, LockKeyhole, Mic, MicOff, PhoneOff, X } from 'lucide-react';
import { useNoZoom } from '../../../lib/noZoom';
import { clockText } from '../meetings.model';
import { DEVICE } from '../meetings.service';
import { host, setMic } from '../room/controls';
import { chosen } from '../room/devices';
import { inside, show, type RoomNow, type View } from '../room/roomStore';
import { leave } from '../room/session';
import { stopRecording, useRecording } from '../record/recorder.controller';
import { ChatPanel } from './ChatPanel';
import { MeetBar, type Panel } from './MeetBar';
import { Popover, Sound, useSecond } from './meetUi';
import { PeoplePanel } from './PeoplePanel';
import { Stage } from './Stage';

const Clock: React.FC<{ since: string }> = ({ since }) => <span role="timer" className="tabular-nums">{clockText(useSecond() - Date.parse(since))}</span>;

/** Everybody sees it, as long as somebody records. Who does it stops it here. */
const RecordMark: React.FC<{ room: RoomNow }> = ({ room }) => {
  const { state, since } = useRecording();
  const who = room.people.find((p) => p.recording && p.device !== DEVICE);
  const mine = state === 'on';
  if (!who && !mine) return null;
  const mark = <><span className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-500 motion-safe:animate-pulse" aria-hidden="true" />{mine ? <span><Clock since={new Date(since).toISOString()} /> Stop</span> : <span>REC</span>}</>;
  const look = 'flex h-9 shrink-0 items-center gap-2 rounded-full border border-red-500/70 px-3 text-[12.5px] font-semibold text-white';
  return mine ? <button type="button" onClick={stopRecording} title="Stop recording" className={`${look} cursor-pointer hover:bg-red-600`}>{mark}</button> : <span title={`${who?.name} records this meeting`} aria-label={`${who?.name} records this meeting`} className={look}>{mark}</span>;
};

const Sounds: React.FC<{ room: RoomNow }> = ({ room }) => (
  <>{[...room.tracks].filter(([name]) => /( mic| sound)$/.test(name)).map(([name, track]) => <Sound key={`${name} ${track.id}`} track={track} output={chosen('audiooutput')} />)}</>
);

/** Somebody knocks: hosts see it at once, wherever they look. */
const Knock: React.FC<{ room: RoomNow }> = ({ room }) => {
  const [first, ...more] = room.people.filter((p) => p.state === 'waiting');
  if (!first) return null;
  return (
    <div role="alert" className="absolute inset-x-3 top-2 z-10 mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-white py-2.5 pl-4 pr-2.5 text-black shadow-2xl">
      <p className="min-w-0 flex-1 text-[13.5px] leading-snug"><span className="font-semibold">{first.name}</span> wants to join{more.length ? ` (and ${more.length} more)` : ''}</p>
      <button type="button" onClick={() => void host('refuse', first.user_id)} className="h-9 cursor-pointer rounded-lg px-3 text-[13px] font-medium hover:bg-zinc-100">No</button>
      <button type="button" onClick={() => void host('admit', first.user_id)} className="h-9 cursor-pointer rounded-lg bg-black px-4 text-[13px] font-semibold text-white hover:bg-zinc-800">Let in</button>
    </div>
  );
};

const Security: React.FC<{ room: RoomNow }> = ({ room }) => (
  <div className="space-y-2 p-4 text-[13px] leading-relaxed text-zinc-300">
    <p className="flex items-center gap-2 text-[14.5px] font-semibold text-white"><LockKeyhole className="h-4 w-4" aria-hidden="true" />End-to-end encrypted</p>
    <p>Sound, picture, screens and chat are locked on your device. The server passes them on and cannot open them. The keys are safe from quantum computers too, and change whenever somebody comes or goes.</p>
    {room.digits && (
      <>
        <p>Read these numbers aloud. If everybody sees the same, nobody listens in between.</p>
        <p aria-label="Security number" className="grid grid-cols-3 gap-2 rounded-xl bg-zinc-800 py-3 text-center font-mono text-[16px] tabular-nums text-white">{room.digits.map((d, i) => <span key={i}>{d}</span>)}</p>
      </>
    )}
  </div>
);

/** The meeting this page is in: over the whole screen, or a bar while its owner does something else. */
export const MeetingRoom: React.FC<{ room: RoomNow }> = ({ room }) => {
  const [panel, setPanel] = useState<Panel>(null);
  const [view, setView] = useState<View>('grid');
  const [safety, setSafety] = useState(false);
  const me = room.people.find((p) => p.device === DEVICE);
  const count = inside(room.people).length;
  useNoZoom(!room.small);
  useEffect(() => {
    if (!room.notice || room.stage === 'ended') return;
    const timer = window.setTimeout(() => show({ notice: null }), 8_000);
    return () => window.clearTimeout(timer);
  }, [room.notice, room.stage]);
  // Being recorded is said once in words, and shown all the time.
  const recorder = room.people.find((p) => p.recording && p.device !== DEVICE)?.name;
  useEffect(() => {
    if (recorder) show({ notice: `${recorder} is recording this meeting.` });
  }, [recorder]);
  // M mutes, but not while somebody writes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (room.small || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest('input, textarea, select, button')) return;
      if (e.key.toLowerCase() === 'm') void setMic(!room.mic);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [room.mic, room.small]);

  if (room.small) {
    return (
      <>
        <Sounds room={room} />
        <div className="theme-fixed fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[80] mx-auto flex h-14 max-w-sm items-center gap-2 rounded-full bg-ink pl-5 pr-2 text-white shadow-xl">
          <button type="button" onClick={() => show({ small: false })} className="min-w-0 flex-1 cursor-pointer text-left"><span className="block truncate text-[14px] font-semibold">{room.title}</span><span className="block text-[12.5px] text-zinc-300">{count} in it. Back to the meeting</span></button>
          <button type="button" onClick={() => void setMic(!room.mic)} aria-label={room.mic ? 'Mute' : 'Unmute'} className={`grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full ${room.mic ? 'bg-zinc-800 hover:bg-zinc-700' : 'bg-white text-black'}`}>{room.mic ? <Mic className="h-5 w-5" aria-hidden="true" /> : <MicOff className="h-5 w-5" aria-hidden="true" />}</button>
          <button type="button" onClick={leave} aria-label="Leave" className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full bg-red-600 hover:bg-red-700"><PhoneOff className="h-5 w-5" aria-hidden="true" /></button>
        </div>
      </>
    );
  }
  const text = room.stage === 'ended' ? room.notice : room.stage === 'waiting' ? 'A host will let you in soon' : room.stage === 'entering' ? 'Joining…' : null;
  return (
    <div role="dialog" aria-modal="true" aria-label={`Meeting ${room.title}`} className="theme-fixed fixed inset-0 z-[80] flex flex-col bg-ink text-white">
      <Sounds room={room} />
      <header className="relative flex shrink-0 items-center gap-2 px-3 pb-2 pt-[max(0.6rem,env(safe-area-inset-top))]">
        {room.stage === 'in' && <button type="button" onClick={() => show({ small: true })} aria-label="Make the meeting small" title="Make the meeting small" className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-white/10"><ChevronDown className="h-6 w-6" aria-hidden="true" /></button>}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[15.5px] font-semibold">{room.title}</h1>
          {room.stage === 'in' && room.begunAt && <p className="text-[12.5px] text-zinc-300"><Clock since={room.begunAt} />, {count === 1 ? 'only you' : `${count} people`}{!room.linked ? ', reconnecting…' : ''}</p>}
        </div>
        {room.stage === 'in' && <RecordMark room={room} />}
        {room.stage === 'in' && <button type="button" onClick={() => setSafety(!safety)} aria-expanded={safety} aria-label={room.locked ? 'End-to-end encrypted. Show the security number' : 'Changing the keys'} className="flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-zinc-700 px-3 text-[12.5px] text-zinc-200 hover:border-white"><LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" /><span className="hidden sm:inline">End-to-end encrypted</span></button>}
        {safety && <Popover label="Encryption" onClose={() => setSafety(false)} className="right-3 top-full w-[min(360px,calc(100vw-1.5rem))]"><Security room={room} /></Popover>}
      </header>
      {text !== null ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
          <p role="status" className="text-[20px] font-semibold">{text}</p>
          {room.stage !== 'ended' && <button type="button" onClick={leave} className="h-11 cursor-pointer rounded-xl border border-zinc-600 px-6 text-[14px] font-medium hover:border-white">Cancel</button>}
        </div>
      ) : (
        <>
          <div className="flex min-h-0 flex-1 gap-2 px-2 sm:px-3">
            <div className="relative min-w-0 flex-1">
              {me?.host && panel !== 'people' && <Knock room={room} />}
              <Stage room={room} view={view} />
              <ul aria-label="Reactions" className="pointer-events-none absolute bottom-14 left-3 space-y-1.5">
                {room.emojis.map((e) => <li key={e.id} className="flex w-fit items-center gap-2 rounded-full bg-shade/70 py-1 pl-2 pr-3 text-[13px] text-snow motion-safe:animate-in motion-safe:slide-in-from-bottom-4"><span className="text-[22px] leading-none">{e.emoji}</span>{room.people.find((p) => p.user_id === e.from)?.name.split(' ')[0] ?? ''}</li>)}
              </ul>
            </div>
            {panel && (
              <aside aria-label={panel === 'people' ? 'People' : 'Chat of the meeting'} className="fixed inset-0 z-20 flex flex-col bg-zinc-900 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] sm:static sm:w-[340px] sm:shrink-0 sm:rounded-2xl sm:p-0">
                <div className="flex shrink-0 items-center justify-between py-2 pl-4 pr-2"><h2 className="text-[16px] font-bold">{panel === 'people' ? 'People' : 'Chat'}</h2><button type="button" onClick={() => setPanel(null)} aria-label="Close" className="grid h-10 w-10 cursor-pointer place-items-center rounded-full hover:bg-zinc-800"><X className="h-5 w-5" aria-hidden="true" /></button></div>
                {panel === 'people' ? <PeoplePanel room={room} isHost={me?.host ?? false} /> : <ChatPanel room={room} />}
              </aside>
            )}
          </div>
          {room.notice && <p role="alert" className="mx-auto mt-2 max-w-md rounded-lg bg-white/10 px-4 py-2 text-center text-[13.5px]">{room.notice}</p>}
          <MeetBar room={room} me={me} panel={panel} onPanel={setPanel} view={view} onView={setView} />
        </>
      )}
    </div>
  );
};
