import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Hand, Maximize2, MicOff, Pin, PinOff } from 'lucide-react';
import { UserAvatar } from '../../../components/UserAvatar';
import { usePictureZoom, WHOLE, type View as Zoomed } from '../../../lib/pictureZoom';
import { toggleFullScreen } from '../../../lib/screen';
import { DEVICE } from '../meetings.service';
import type { MeetPerson } from '../meetings.types';
import { setSeen } from '../room/controls';
import { bestColumns, ordered, sharing, sizeFor, type Size } from '../room/layout';
import { inside, type RoomNow, type View } from '../room/roomStore';
import { Picture, useBox } from './meetUi';

const Tile: React.FC<{ person: MeetPerson; room: RoomNow; pinned: boolean; onPin: () => void; small?: boolean }> = ({ person, room, pinned, onPin, small }) => {
  const own = person.device === DEVICE;
  const cam = own ? room.localCam?.getVideoTracks()[0] : person.cam_v !== null ? room.tracks.get(`${person.device} cam`) : undefined;
  const mic = own ? room.mic : person.mic;
  const speaking = room.speaking.includes(person.device ?? '');
  const name = own ? 'You' : person.name;
  return (
    <div role="group" aria-label={name} className={`group relative flex h-full w-full items-center justify-center overflow-hidden rounded-2xl bg-zinc-900 outline outline-[3px] -outline-offset-[3px] transition-[outline-color] ${speaking ? 'outline-white' : 'outline-transparent'}`}>
      {cam ? <Picture track={cam} mirror={own && !room.back} label={`Camera of ${name}`} /> : <UserAvatar name={person.name} avatarUrl={person.avatar_url} size={small ? 'lg' : 'xl'} className={small ? '' : 'sm:!h-24 sm:!w-24 sm:!text-[32px]'} />}
      {person.hand_at && <span className="absolute left-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-amber-300 text-black" title="Hand raised"><Hand className="h-[18px] w-[18px]" aria-label="Hand raised" /></span>}
      <button type="button" onClick={onPin} aria-label={pinned ? `Unpin ${name}` : `Pin ${name}`} aria-pressed={pinned} className={`absolute right-2 top-2 grid h-9 w-9 cursor-pointer place-items-center rounded-full bg-shade/55 text-snow hover:bg-shade/80 focus-visible:opacity-100 ${pinned ? '' : 'opacity-0 group-hover:opacity-100'}`}>
        {pinned ? <PinOff className="h-4 w-4" aria-hidden="true" /> : <Pin className="h-4 w-4" aria-hidden="true" />}
      </button>
      <span className="absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-full bg-shade/60 px-2.5 py-1 text-[12.5px] font-medium text-snow">
        {!mic && <MicOff className="h-3.5 w-3.5 shrink-0" aria-label="Microphone off" />}
        <span className="truncate">{name}</span>
      </span>
    </div>
  );
};

const Shared: React.FC<{ person: MeetPerson; room: RoomNow }> = ({ person, room }) => {
  const own = person.device === DEVICE;
  const track = own ? room.localScreen?.getVideoTracks()[0] : room.tracks.get(`${person.device} screen`);
  const [box] = useBox<HTMLDivElement>();
  // Small letters on a phone: the picture is enlarged, the page is not.
  const picture = useRef<HTMLDivElement>(null);
  const zoomed = useRef<Zoomed>(WHOLE);
  usePictureZoom(picture, zoomed, Boolean(track));
  return (
    <div ref={box} className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-2xl bg-black">
      {track ? <div ref={picture} className="h-full w-full"><Picture track={track} whole label={`Screen of ${own ? 'you' : person.name}`} /></div> : <p className="text-[14px] text-zinc-300">Opening the screen of {person.name}…</p>}
      <span className="absolute bottom-2 left-2 rounded-full bg-shade/70 px-3 py-1 text-[12.5px] font-medium text-snow">{own ? 'You show your screen' : `${person.name} shows a screen`}</span>
      {document.fullscreenEnabled && <button type="button" onClick={() => void toggleFullScreen(box.current).catch(() => undefined)} aria-label="Full screen" className="absolute bottom-2 right-2 grid h-9 w-9 cursor-pointer place-items-center rounded-full bg-shade/70 text-snow hover:bg-shade"><Maximize2 className="h-4 w-4" aria-hidden="true" /></button>}
    </div>
  );
};

/** The faces, or one large picture with the others beside it. Asks only for pictures that can be seen. */
export const Stage: React.FC<{ room: RoomNow; view: View }> = ({ room, view }) => {
  const [ref, box] = useBox<HTMLDivElement>();
  const [page, setPage] = useState(0);
  const [pinned, setPinned] = useState<string | null>(null);
  const people = inside(room.people);
  const phone = box.width < 640;
  const screen = sharing(people);
  const others = people.filter((p) => p.device !== DEVICE);
  const alone = others.length === 1 && !screen && !pinned;
  const star = screen ? null : (people.find((p) => p.device === pinned) ?? (view === 'speaker' || alone ? (others.find((p) => p.device === room.speaker) ?? others[0]) : undefined) ?? null);
  const big = screen ?? star;
  const strip = big !== null;
  const wide = box.width > box.height;
  const perPage = strip ? (phone ? 3 : 5) : phone ? 8 : box.width < 1100 ? 9 : 16;
  const rest = alone ? people.filter((p) => p.device === DEVICE) : ordered(strip && !screen ? people.filter((p) => p !== star) : people, room.speaker, perPage, pinned);
  const pages = Math.max(1, Math.ceil(rest.length / perPage));
  const at = Math.min(page, pages - 1);
  const shown = rest.slice(at * perPage, (at + 1) * perPage);

  const sizes = new Map<string, Size>();
  if (!room.small) {
    for (const p of shown) if (p.device && p.device !== DEVICE) sizes.set(p.device, strip ? 'c' : sizeFor(shown.length));
    if (star?.device && star.device !== DEVICE) sizes.set(star.device, 'a');
  }
  const wanted = JSON.stringify([...sizes]);
  useEffect(() => setSeen(new Map(JSON.parse(wanted) as [string, Size][])), [wanted]);

  const tile = (p: MeetPerson, small?: boolean) => <Tile key={p.device} person={p} room={room} small={small} pinned={pinned === p.device} onPin={() => setPinned((d) => (d === p.device ? null : p.device))} />;
  const turn = (by: number, label: string, Icon: typeof ChevronLeft, side: string) => (
    <button type="button" onClick={() => setPage(at + by)} disabled={at + by < 0 || at + by >= pages} aria-label={label} className={`absolute top-1/2 z-[1] grid h-10 w-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-shade/60 text-snow hover:bg-shade/80 disabled:hidden ${side}`}><Icon className="h-5 w-5" aria-hidden="true" /></button>
  );
  const columns = bestColumns(shown.length, box.width, box.height);
  const rows = Math.max(1, Math.ceil(shown.length / columns));
  return (
    <div ref={ref} className="relative h-full min-h-0 w-full">
      {alone && big ? (
        <>
          {tile(big)}
          <div className="absolute bottom-3 right-3 aspect-[3/4] w-[104px] shadow-xl sm:aspect-video sm:w-60">{tile(shown[0], true)}</div>
        </>
      ) : big ? (
        <div className={`flex h-full gap-2 ${wide ? 'flex-row' : 'flex-col'}`}>
          <div className="min-h-0 min-w-0 flex-1">{screen ? <Shared person={screen} room={room} /> : tile(big)}</div>
          {shown.length > 0 && (
            <div className={`flex shrink-0 gap-2 ${wide ? 'w-[clamp(120px,17%,240px)] flex-col justify-center' : 'h-[22%] min-h-[92px] justify-center'}`}>
              {shown.map((p) => <div key={p.device} className={wide ? 'aspect-video w-full min-h-0 shrink' : 'aspect-[4/3] h-full min-w-0 shrink'}>{tile(p, true)}</div>)}
            </div>
          )}
        </div>
      ) : (
        <div className="flex h-full flex-wrap content-center justify-center gap-2">
          {shown.map((p) => <div key={p.device} className="min-h-0 min-w-0" style={{ width: `calc((100% - ${(columns - 1) * 8}px) / ${columns})`, height: `calc((100% - ${(rows - 1) * 8}px) / ${rows})`, maxHeight: phone ? undefined : `${((box.width / columns) * 10) / 16}px` }}>{tile(p, shown.length > 6)}</div>)}
        </div>
      )}
      {pages > 1 && <>{turn(-1, 'Page before', ChevronLeft, 'left-1')}{turn(1, 'Next page', ChevronRight, 'right-1')}<span className="absolute bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-shade/60 px-2.5 py-0.5 text-[12px] tabular-nums text-snow">{at + 1} of {pages}</span></>}
    </div>
  );
};
