import React, { useState } from 'react';
import { Crown, Hand, Link2, MicOff, Mic, MoreVertical } from 'lucide-react';
import { UserAvatar } from '../../../components/UserAvatar';
import { linkOf } from '../meetings.navigation';
import { DEVICE } from '../meetings.service';
import type { HostAction, MeetPerson } from '../meetings.types';
import { host } from '../room/controls';
import { inside, type RoomNow } from '../room/roomStore';

const ITEM = 'flex min-h-11 w-full cursor-pointer items-center px-4 text-left text-[14px] hover:bg-zinc-800';

const Row: React.FC<{ person: MeetPerson; mine: boolean; children?: React.ReactNode }> = ({ person, mine, children }) => (
  <li className="flex items-center gap-3 px-4 py-2">
    <UserAvatar name={person.name} avatarUrl={person.avatar_url} size="md" />
    <span className="min-w-0 flex-1">
      <span className="flex items-center gap-1.5 text-[14.5px] font-semibold"><span className="truncate">{person.name}{mine ? ' (you)' : ''}</span>{person.host && <Crown className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-label="Host" />}</span>
      <span className="block truncate text-[12.5px] text-zinc-400">{person.title}</span>
    </span>
    {children}
  </li>
);

export const PeoplePanel: React.FC<{ room: RoomNow; isHost: boolean }> = ({ room, isHost }) => {
  const [menu, setMenu] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const people = inside(room.people);
  const waiting = room.people.filter((p) => p.state === 'waiting');
  const hands = people.filter((p) => p.hand_at).sort((a, b) => (a.hand_at ?? '').localeCompare(b.hand_at ?? ''));
  const sorted = [...hands, ...people.filter((p) => !p.hand_at).sort((a, b) => Number(b.device === DEVICE) - Number(a.device === DEVICE) || a.name.localeCompare(b.name))];
  const act = (action: HostAction, p: MeetPerson) => {
    setMenu(null);
    void host(action, p.user_id);
  };
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-4">
      <div className="flex gap-2 px-4 pb-3">
        <button type="button" onClick={() => void navigator.clipboard.writeText(linkOf(room.code)).then(() => setCopied(true))} className="flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-white px-3 text-[13px] font-semibold text-black hover:bg-zinc-200"><Link2 className="h-4 w-4" aria-hidden="true" />{copied ? 'Link copied' : 'Copy the link'}</button>
        {isHost && <button type="button" onClick={() => void host('mute_all')} className="h-10 flex-1 cursor-pointer rounded-lg border border-zinc-600 px-3 text-[13px] font-medium hover:border-white">Mute everyone</button>}
      </div>
      {waiting.length > 0 && (
        <section aria-label="Waiting to be let in" className="mb-2 border-y border-zinc-700 py-2">
          <div className="flex items-center justify-between px-4 py-1"><h3 className="text-[13px] font-semibold">Waiting to be let in ({waiting.length})</h3>{waiting.length > 1 && <button type="button" onClick={() => void host('admit_all')} className="h-9 cursor-pointer text-[13px] underline underline-offset-4">Let all in</button>}</div>
          <ul>{waiting.map((p) => <Row key={p.user_id} person={p} mine={false}><button type="button" onClick={() => act('refuse', p)} aria-label={`Do not let ${p.name} in`} className="h-9 cursor-pointer rounded-lg px-2 text-[13px] text-zinc-300 hover:bg-zinc-800">No</button><button type="button" onClick={() => act('admit', p)} aria-label={`Let ${p.name} in`} className="h-9 cursor-pointer rounded-lg bg-white px-3 text-[13px] font-semibold text-black hover:bg-zinc-200">Let in</button></Row>)}</ul>
        </section>
      )}
      <h3 className="px-4 pb-1 pt-2 text-[13px] font-semibold text-zinc-300">In the meeting ({people.length})</h3>
      <ul>
        {sorted.map((p) => {
          const mine = p.device === DEVICE;
          return (
            <React.Fragment key={p.user_id}>
              <Row person={p} mine={mine}>
                {p.hand_at && <Hand className="h-[18px] w-[18px] shrink-0 text-amber-300" aria-label="Hand raised" />}
                {p.mic ? <Mic className="h-[18px] w-[18px] shrink-0 text-zinc-300" aria-label="Microphone on" /> : <MicOff className="h-[18px] w-[18px] shrink-0 text-zinc-500" aria-label="Microphone off" />}
                {isHost && !mine && <button type="button" onClick={() => setMenu((m) => (m === p.user_id ? null : p.user_id))} aria-label={`Options for ${p.name}`} aria-expanded={menu === p.user_id} className="-mr-2 grid h-10 w-9 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-zinc-800"><MoreVertical className="h-[18px] w-[18px]" aria-hidden="true" /></button>}
              </Row>
              {menu === p.user_id && (
                <li className="mx-4 mb-2 overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950">
                  {p.mic && <button type="button" onClick={() => act('mute', p)} className={ITEM}>Mute</button>}
                  {p.hand_at && <button type="button" onClick={() => act('lower_hand', p)} className={ITEM}>Lower the hand</button>}
                  {p.screen_v !== null && <button type="button" onClick={() => act('stop_screen', p)} className={ITEM}>Stop the screen</button>}
                  <button type="button" onClick={() => act(p.host ? 'unhost' : 'host', p)} className={ITEM}>{p.host ? 'No longer a host' : 'Make a host'}</button>
                  <button type="button" onClick={() => act('remove', p)} className={`${ITEM} text-red-400`}>Take out of the meeting</button>
                </li>
              )}
            </React.Fragment>
          );
        })}
      </ul>
    </div>
  );
};
