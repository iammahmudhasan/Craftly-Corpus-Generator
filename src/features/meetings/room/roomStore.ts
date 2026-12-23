import { useSyncExternalStore } from 'react';
import type { MeetLine, MeetPerson, MeetRules } from '../meetings.types';

export type View = 'grid' | 'speaker';

/** The meeting this page is in, as the screen shows it. There is never more than one. */
export interface RoomNow {
  id: string;
  code: string;
  title: string;
  stage: 'entering' | 'waiting' | 'in' | 'ended';
  begunAt: string | null;
  people: MeetPerson[];
  rules: MeetRules;
  mic: boolean;
  cam: boolean;
  back: boolean;
  screen: boolean;
  /** The microphone, camera and screen of this page. */
  localCam: MediaStream | null;
  localScreen: MediaStream | null;
  /** "<device> <kind>" */
  tracks: Map<string, MediaStreamTrack>;
  /** Devices that speak now, the loudest first. */
  speaking: string[];
  /** Who spoke last. */
  speaker: string | null;
  lines: MeetLine[];
  unread: number;
  emojis: { id: string; from: string; emoji: string }[];
  digits: string[] | null;
  /** The keys fit the people who are in. */
  locked: boolean;
  linked: boolean;
  notice: string | null;
  small: boolean;
  /** Devices whose camera is on the screen now, and whether large. */
  seen: Map<string, 'a' | 'b' | 'c'>;
}

export let room: RoomNow | null = null;
const listeners = new Set<() => void>();
export const setRoom = (next: RoomNow | null) => {
  room = next;
  listeners.forEach((l) => l());
};
export const show = (next: Partial<RoomNow>) => room && setRoom({ ...room, ...next });
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useRoom = (): RoomNow | null => useSyncExternalStore(subscribe, () => room);
export const useInMeeting = (): boolean => useRoom() !== null;

export const inside = (people: MeetPerson[]) => people.filter((p) => p.state === 'in');
