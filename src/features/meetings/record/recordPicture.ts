import { DEVICE } from '../meetings.service';
import { clockText } from '../meetings.model';
import type { MeetPerson } from '../meetings.types';
import type { Size } from '../room/layout';
import { inside, room } from '../room/roomStore';
import { movingPicture, type Moving } from './movingPicture';
import { contain, cover, picturesOf, sceneOf, upright, type Box, type Scene } from './scene';

const [INK, TILE, SNOW, QUIET, SHADE] = ['rgb(9 9 11)', 'rgb(39 39 42)', 'rgb(255 255 255)', 'rgb(161 161 170)', 'rgb(0 0 0 / 0.6)'];
const FONT = "'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', system-ui, sans-serif";

export interface Painter {
  canvas: HTMLCanvasElement;
  /** Paints the meeting as it is now. */
  paint: () => void;
  close: () => void;
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => Array.from(w)[0]).join('').toUpperCase();

/** Draws the meeting for the recording. `onWant` hears which cameras it needs, and how large. */
export function paintMeeting(width: number, height: number, onWant: (want: Map<string, Size>) => void): Painter {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;
  const moving = new Map<MediaStreamTrack, Moving>();
  const faces = new Map<string, ImageBitmap | null>();
  let wanted = '';

  const trackOf = (p: MeetPerson, kind: 'cam' | 'screen'): MediaStreamTrack | undefined => {
    if (p.device === DEVICE) return (kind === 'cam' ? room?.localCam : room?.localScreen)?.getVideoTracks()[0];
    return (kind === 'cam' ? p.cam_v : p.screen_v) === null ? undefined : room?.tracks.get(`${p.device} ${kind}`);
  };
  const pictureOf = (track: MediaStreamTrack): Moving => {
    let m = moving.get(track);
    if (!m) moving.set(track, (m = movingPicture(track)));
    return m;
  };
  // Fetched as data: a picture straight from another address would lock the canvas.
  const faceOf = (url: string | null): ImageBitmap | null => {
    if (!url) return null;
    if (!faces.has(url)) {
      faces.set(url, null);
      void fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status))))).then((b) => createImageBitmap(b)).then((b) => faces.set(url, b)).catch(() => undefined);
    }
    return faces.get(url) ?? null;
  };
  const rounded = (b: Box, radius: number) => {
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, radius);
  };
  const within = (b: Box, radius: number, run: () => void) => {
    ctx.save();
    rounded(b, radius);
    ctx.clip();
    run();
    ctx.restore();
  };
  const words = (text: string, x: number, y: number, size: number, most: number, colour = SNOW, weight = 600) => {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = colour;
    let shown = text;
    if (ctx.measureText(text).width > most) {
      const letters = Array.from(text);
      while (letters.length > 1 && ctx.measureText(`${letters.join('')}…`).width > most) letters.pop();
      shown = `${letters.join('').trimEnd()}…`;
    }
    ctx.fillText(shown, x, y);
    return ctx.measureText(shown).width;
  };
  const label = (text: string, b: Box, size: number) => {
    ctx.font = `600 ${size}px ${FONT}`;
    const most = b.w - 36;
    const w = Math.min(ctx.measureText(text).width, most) + 20;
    ctx.fillStyle = SHADE;
    rounded({ x: b.x + 8, y: b.y + b.h - size * 1.9 - 8, w, h: size * 1.9 }, size);
    ctx.fill();
    words(text, b.x + 18, b.y + b.h - 8 - size * 0.95, size, most);
  };

  const tile = (p: MeetPerson, b: Box) => {
    const radius = Math.min(18, b.h * 0.08);
    const cam = trackOf(p, 'cam');
    ctx.fillStyle = TILE;
    rounded(b, radius);
    ctx.fill();
    const drawn = cam ? pictureOf(cam).draw((picture, w, h) => {
      if (upright(w, h)) {
        const at = contain(w, h, b);
        return within(b, radius, () => ctx.drawImage(picture, at.x, at.y, at.w, at.h));
      }
      const part = cover(w, h, b);
      within(b, radius, () => ctx.drawImage(picture, part.x, part.y, part.w, part.h, b.x, b.y, b.w, b.h));
    }) : false;
    if (!drawn) {
      const d = b.h * 0.42;
      const circle = { x: b.x + (b.w - d) / 2, y: b.y + (b.h - d) / 2, w: d, h: d };
      const face = faceOf(p.avatar_url);
      if (face) {
        const part = cover(face.width, face.height, circle);
        within(circle, d / 2, () => ctx.drawImage(face, part.x, part.y, part.w, part.h, circle.x, circle.y, d, d));
      } else {
        ctx.fillStyle = INK;
        rounded(circle, d / 2);
        ctx.fill();
        ctx.textAlign = 'center';
        words(initials(p.name), circle.x + d / 2, circle.y + d / 2, d * 0.38, d);
        ctx.textAlign = 'left';
      }
    }
    if (room?.speaking.includes(p.device ?? '')) {
      ctx.strokeStyle = SNOW;
      ctx.lineWidth = 4;
      rounded({ x: b.x + 2, y: b.y + 2, w: b.w - 4, h: b.h - 4 }, radius);
      ctx.stroke();
    }
    label(p.name, b, Math.max(13, Math.min(20, b.h * 0.06)));
  };

  const shared = ({ person, box }: NonNullable<Scene['screen']>) => {
    const track = trackOf(person, 'screen');
    const drawn = track ? pictureOf(track).draw((picture, w, h) => {
      const at = contain(w, h, box);
      ctx.drawImage(picture, at.x, at.y, at.w, at.h);
    }) : false;
    if (!drawn) words(`Opening the screen of ${person.name}`, box.x + 24, box.y + box.h / 2, 20, box.w - 48, QUIET, 500);
  };

  const paint = () => {
    if (!room) return;
    const scene = sceneOf(inside(room.people), room.speaker, width, height);
    const want = picturesOf(scene);
    const text = JSON.stringify([...want]);
    if (text !== wanted) {
      wanted = text;
      onWant(want);
    }
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, width, height);
    if (scene.screen) shared(scene.screen);
    scene.tiles.forEach((t) => tile(t.person, t.box));
    const y = height - 26;
    const w = words(room.title, 20, y, 18, width * 0.5);
    const clock = room.begunAt ? clockText(Date.now() - Date.parse(room.begunAt)) : '';
    words([clock, scene.screen && `${scene.screen.person.name} shows a screen`, scene.more > 0 && `${scene.more} more in the meeting`].filter(Boolean).join('   '), 20 + w + 20, y, 16, width - w - 60, QUIET, 500);
    // What is no longer in the meeting is let go.
    const live = new Set([...room.tracks.values(), ...(room.localCam?.getTracks() ?? []), ...(room.localScreen?.getTracks() ?? [])]);
    moving.forEach((m, track) => {
      if (live.has(track) && track.readyState !== 'ended') return;
      m.close();
      moving.delete(track);
    });
  };
  return {
    canvas,
    paint,
    close: () => {
      moving.forEach((m) => m.close());
      moving.clear();
      faces.forEach((f) => f?.close());
    },
  };
}
