import type { MeetPerson } from '../meetings.types';

export type Size = 'a' | 'b' | 'c';

/** How many columns show `count` pictures of 16:9 the largest in this room. */
export function bestColumns(count: number, width: number, height: number, gap = 8): number {
  let best = 1;
  let widest = 0;
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const w = Math.min((width - gap * (columns - 1)) / columns, (((height - gap * (rows - 1)) / rows) * 16) / 9);
    if (w > widest + 0.5) {
      widest = w;
      best = columns;
    }
  }
  return best;
}

/** Fewer tiles are larger, and ask for a larger picture. */
export const sizeFor = (tiles: number): Size => (tiles <= 2 ? 'a' : tiles <= 6 ? 'b' : 'c');

/** People stay in their places; who speaks and is not on the first page takes its last place. */
export function ordered(people: MeetPerson[], speaker: string | null, perPage: number, pinned: string | null): MeetPerson[] {
  const list = [...people];
  const move = (device: string | null, to: number) => {
    const at = list.findIndex((p) => p.device === device);
    if (device && at > to) list.splice(to, 0, ...list.splice(at, 1));
  };
  if (list.findIndex((p) => p.device === speaker) >= perPage) move(speaker, perPage - 1);
  move(pinned, 0);
  return list;
}

/** Whose screen is shown: the one that began last. */
export const sharing = (people: MeetPerson[]): MeetPerson | null => people.filter((p) => p.screen_v !== null).sort((a, b) => (b.screen_v ?? 0) - (a.screen_v ?? 0))[0] ?? null;
