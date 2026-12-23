import React, { useState } from 'react';
import { Circle, Hand, MessageSquare, Mic, MicOff, MonitorUp, MonitorX, MoreHorizontal, PhoneOff, SmilePlus, Square, SwitchCamera, Users, Video, VideoOff } from 'lucide-react';
import type { HostAction, MeetPerson } from '../meetings.types';
import { canShareScreen } from '../../../lib/screen';
import { changeMic, host, react, setCam, setHand, setMic, shareScreen, stopScreen } from '../room/controls';
import type { RoomNow, View } from '../room/roomStore';
import { endForAll, leave } from '../room/session';
import { canRecord, startRecording, stopRecording, useRecording } from '../record/recorder.controller';
import { DevicePicker } from './DevicePicker';
import { BarButton, Popover } from './meetUi';

export type Panel = 'people' | 'chat' | null;
const EMOJIS = ['👍', '👏', '❤️', '😂', '😮', '🎉', '🙏', '👎'];
const ITEM = 'flex min-h-11 w-full cursor-pointer items-center gap-3 px-4 text-left text-[14px] hover:bg-zinc-800';
const ICON = 'h-[22px] w-[22px]';

const Rule: React.FC<{ label: string; on: boolean; actions: [HostAction, HostAction] }> = ({ label, on, actions }) => (
  <button type="button" role="switch" aria-checked={on} onClick={() => void host(actions[on ? 1 : 0])} className={`${ITEM} justify-between`}>
    <span>{label}</span>
    <span className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${on ? 'bg-violet-600' : 'bg-zinc-600'}`} aria-hidden="true"><span className={`absolute top-1 h-4 w-4 rounded-full bg-snow transition-[left] ${on ? 'left-5' : 'left-1'}`} /></span>
  </button>
);

export const MeetBar: React.FC<{ room: RoomNow; me?: MeetPerson; panel: Panel; onPanel: (panel: Panel) => void; view: View; onView: (view: View) => void }> = ({ room, me, panel, onPanel, view, onView }) => {
  const [open, setOpen] = useState<'react' | 'more' | 'leave' | null>(null);
  const isHost = me?.host ?? false;
  const hand = Boolean(me?.hand_at);
  const waiting = room.people.filter((p) => p.state === 'waiting').length;
  const mayShare = canShareScreen() && (isHost || room.rules.members_share);
  const { state: film } = useRecording();
  const recording = film === 'on' || film === 'starting';
  const mayRecord = isHost && canRecord();
  const record = recording ? stopRecording : () => void startRecording();
  const recordText = recording ? 'Stop recording' : 'Record the meeting';
  const recordIcon = recording ? <Square className="h-5 w-5 fill-current text-red-500" aria-hidden="true" /> : <Circle className="h-5 w-5 fill-red-500 text-red-500" aria-hidden="true" />;
  const close = () => setOpen(null);
  const then = (run: () => void) => () => {
    close();
    run();
  };
  const toggle = (what: Exclude<Panel, null>) => onPanel(panel === what ? null : what);
  const share = room.screen ? () => stopScreen() : () => void shareScreen();
  return (
    <footer className="relative flex shrink-0 items-center justify-center gap-2.5 px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:gap-3">
      <BarButton label={room.mic ? 'Mute' : 'Unmute'} look={room.mic ? 'off' : 'bad'} pressed={!room.mic} onClick={() => void setMic(!room.mic)}>{room.mic ? <Mic className={ICON} aria-hidden="true" /> : <MicOff className={ICON} aria-hidden="true" />}</BarButton>
      <BarButton label={room.cam ? 'Turn the camera off' : 'Turn the camera on'} look={room.cam ? 'off' : 'bad'} pressed={room.cam} onClick={() => void setCam(!room.cam)}>{room.cam ? <Video className={ICON} aria-hidden="true" /> : <VideoOff className={ICON} aria-hidden="true" />}</BarButton>
      {mayShare && <BarButton label={room.screen ? 'Stop showing the screen' : 'Show the screen'} look={room.screen ? 'on' : 'off'} pressed={room.screen} className="hidden sm:grid" onClick={share}>{room.screen ? <MonitorX className={ICON} aria-hidden="true" /> : <MonitorUp className={ICON} aria-hidden="true" />}</BarButton>}
      {mayRecord && <BarButton label={recordText} look={recording ? 'on' : 'off'} pressed={recording} className="hidden sm:grid" onClick={record}>{recordIcon}</BarButton>}
      <BarButton label={hand ? 'Lower the hand' : 'Raise the hand'} look={hand ? 'on' : 'off'} pressed={hand} onClick={() => setHand(!hand)}><Hand className={ICON} aria-hidden="true" /></BarButton>
      <BarButton label="React" className="hidden sm:grid" onClick={() => setOpen(open === 'react' ? null : 'react')}><SmilePlus className={ICON} aria-hidden="true" /></BarButton>
      <BarButton label="People" look={panel === 'people' ? 'on' : 'off'} pressed={panel === 'people'} count={waiting} className="hidden sm:grid" onClick={() => toggle('people')}><Users className={ICON} aria-hidden="true" /></BarButton>
      <BarButton label="Chat of the meeting" look={panel === 'chat' ? 'on' : 'off'} pressed={panel === 'chat'} count={panel === 'chat' ? 0 : room.unread} className="hidden sm:grid" onClick={() => toggle('chat')}><MessageSquare className={ICON} aria-hidden="true" /></BarButton>
      <BarButton label="More" look={open === 'more' ? 'on' : 'off'} onClick={() => setOpen(open === 'more' ? null : 'more')}>
        <MoreHorizontal className={ICON} aria-hidden="true" />
        {waiting + room.unread > 0 && <span className="absolute right-0 top-0 h-3 w-3 rounded-full bg-violet-500 sm:hidden" aria-label="Something new" />}
      </BarButton>
      <BarButton label="Leave" look="bad" className="!w-16" onClick={() => (isHost ? setOpen(open === 'leave' ? null : 'leave') : leave())}><PhoneOff className={ICON} aria-hidden="true" /></BarButton>

      {open === 'react' && (
        <Popover label="Reactions" onClose={close} className="bottom-full flex gap-1 px-2 py-1.5">
          {EMOJIS.map((e) => <button key={e} type="button" onClick={then(() => void react(e))} aria-label={`React ${e}`} className="grid h-11 w-11 cursor-pointer place-items-center rounded-full text-[24px] hover:bg-zinc-800">{e}</button>)}
        </Popover>
      )}
      {open === 'leave' && (
        <Popover label="Leave" onClose={close} className="bottom-full right-3 w-64 py-1 sm:right-auto">
          <button type="button" onClick={leave} className={ITEM}>Leave the meeting</button>
          <button type="button" onClick={then(() => void endForAll().catch(() => undefined))} className={`${ITEM} text-red-400`}>End it for everybody</button>
        </Popover>
      )}
      {open === 'more' && (
        <Popover label="More" onClose={close} className="bottom-full right-3 w-[min(320px,calc(100vw-1.5rem))] py-1 sm:right-auto">
          <div className="sm:hidden">
            <div className="flex justify-between px-2 py-1">{EMOJIS.slice(0, 7).map((e) => <button key={e} type="button" onClick={then(() => void react(e))} aria-label={`React ${e}`} className="grid h-11 w-10 cursor-pointer place-items-center text-[23px]">{e}</button>)}</div>
            <button type="button" onClick={then(() => onPanel('people'))} className={ITEM}><Users className="h-5 w-5" aria-hidden="true" />People{waiting > 0 ? ` (${waiting} waiting)` : ''}</button>
            <button type="button" onClick={then(() => onPanel('chat'))} className={ITEM}><MessageSquare className="h-5 w-5" aria-hidden="true" />Chat{room.unread > 0 ? ` (${room.unread} new)` : ''}</button>
            {mayShare && <button type="button" onClick={then(share)} className={ITEM}>{room.screen ? <MonitorX className="h-5 w-5" aria-hidden="true" /> : <MonitorUp className="h-5 w-5" aria-hidden="true" />}{room.screen ? 'Stop showing the screen' : 'Show the screen'}</button>}
            {mayRecord && <button type="button" onClick={then(record)} className={ITEM}>{recordIcon}{recordText}</button>}
            {room.cam && <button type="button" onClick={then(() => void setCam(true, !room.back))} className={ITEM}><SwitchCamera className="h-5 w-5" aria-hidden="true" />Other camera</button>}
          </div>
          <button type="button" onClick={then(() => onView(view === 'grid' ? 'speaker' : 'grid'))} className={ITEM}>{view === 'grid' ? 'Show who speaks large' : 'Show everybody the same size'}</button>
          {isHost && (
            <div className="my-1 border-y border-zinc-700 py-1">
              <Rule label="Lock: nobody else comes in" on={room.rules.locked} actions={['lock', 'unlock']} />
              <Rule label="Let in people without an invitation myself" on={room.rules.lobby} actions={['lobby', 'no_lobby']} />
              <Rule label="Everybody may show a screen" on={room.rules.members_share} actions={['members_share', 'hosts_share']} />
            </div>
          )}
          <div className="px-4 py-2"><DevicePicker dark onChange={(kind) => void (kind === 'audioinput' ? changeMic() : kind === 'videoinput' && room.cam ? setCam(true) : undefined)} /></div>
        </Popover>
      )}
    </footer>
  );
};
