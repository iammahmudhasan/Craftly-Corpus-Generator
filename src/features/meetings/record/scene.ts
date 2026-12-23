import type { MeetPerson } from '../meetings.types';
import { bestColumns, ordered, sharing, sizeFor, type Size } from '../room/layout';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Scene {
  screen: { person: MeetPerson; box: Box } | null;
  tiles: { person: MeetPerson; box: Box }[];
  /** People there is no tile for. */
  more: number;
}

const GAP = 12;
const FOOT = 52;
const FACES = 9;
const BESIDE = 4;

/** Where everything stands in a recording: a screen with faces beside it, or the faces alone. */
export function sceneOf(people: MeetPerson[], speaker: string | null, width: number, height: number): Scene {
  const area = { x: GAP, y: GAP, w: width - 2 * GAP, h: height - GAP - FOOT };
  const screen = sharing(people);
  const shown = ordered(people, speaker, screen ? BESIDE : FACES, null).slice(0, screen ? BESIDE : FACES);
  const more = people.length - shown.length;
  if (screen) {
    const h = (area.h - GAP * (BESIDE - 1)) / BESIDE;
    const w = Math.min((h * 16) / 9, area.w * 0.2);
    const left = area.x + area.w - w;
    const top = area.y + (area.h - shown.length * h - (shown.length - 1) * GAP) / 2;
    return { screen: { person: screen, box: { ...area, w: area.w - w - GAP } }, tiles: shown.map((person, i) => ({ person, box: { x: left, y: top + i * (h + GAP), w, h } })), more };
  }
  const columns = bestColumns(shown.length, area.w, area.h, GAP);
  const rows = Math.max(1, Math.ceil(shown.length / columns));
  const w = Math.min((area.w - GAP * (columns - 1)) / columns, (((area.h - GAP * (rows - 1)) / rows) * 16) / 9);
  const h = (w * 9) / 16;
  const top = area.y + (area.h - rows * h - (rows - 1) * GAP) / 2;
  const tiles = shown.map((person, i) => {
    const row = Math.floor(i / columns);
    const inRow = Math.min(columns, shown.length - row * columns);
    const left = area.x + (area.w - inRow * w - (inRow - 1) * GAP) / 2;
    return { person, box: { x: left + (i % columns) * (w + GAP), y: top + row * (h + GAP), w, h } };
  });
  return { screen: null, tiles, more };
}

/** The pictures a scene needs, and how large. */
export const picturesOf = (scene: Scene): Map<string, Size> =>
  new Map(scene.tiles.flatMap(({ person }) => (person.device ? [[person.device, scene.screen ? 'c' : sizeFor(scene.tiles.length)] as [string, Size]] : [])));

/** The part of a picture that fills a box without bending it. */
export function cover(width: number, height: number, box: Box): Box {
  const scale = Math.max(box.w / width, box.h / height);
  const [w, h] = [box.w / scale, box.h / scale];
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}
/** The largest place for a whole picture in a box. */
export function contain(width: number, height: number, box: Box): Box {
  const scale = Math.min(box.w / width, box.h / height);
  const [w, h] = [width * scale, height * scale];
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/** "Weekly sync 2026-12-23 21.05.09", as a file name every system takes. */
export function recordingName(title: string, at: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const clean = title.replace(/[\\/:*?"<>|~#%\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+/, '').slice(0, 60).trim();
  return `${clean || 'Meeting'} ${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}.${two(at.getMinutes())}.${two(at.getSeconds())}`;
}

/** Upright pictures, from a phone, are shown whole: filling a wide box would cut heads off. */
export const upright = (width: number, height: number) => height > width * 1.1;
