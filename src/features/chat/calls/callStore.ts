import { useSyncExternalStore } from 'react';
import type { Bytes } from '../crypto/primitives';
import type { CallNow } from './calls.types';
import type { Peer } from './peer';

/** Everything of the call this page is in. There is never more than one. */
export interface Running {
  key: Bytes;
  worker: Worker;
  peers: Map<string, Peer>;
  servers: Promise<RTCIceServer[]>;
  after: number;
  /** Notes that came live, so they are not read twice. */
  done: Set<number>;
  /** The newest note of each device that said what is on. */
  told: Map<string, number>;
  timer: number | undefined;
  /** When the first connection was begun; null once it was reported. */
  begun: number | null;
  reading: boolean;
  again: boolean;
  wake: { release(): Promise<void> } | null;
}

export let now: CallNow | null = null;
export let run: Running | null = null;
export const setNow = (next: CallNow | null) => {
  now = next;
  listeners.forEach((l) => l());
};
export const setRun = (next: Running | null) => {
  run = next;
};
const listeners = new Set<() => void>();
export const show = (next: Partial<CallNow>) => {
  if (!now) return;
  now = { ...now, ...next };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useCallNow = (): CallNow | null => useSyncExternalStore(subscribe, () => now);
export const useInCall = (): boolean => useCallNow() !== null;
export const inCall = () => run !== null;
/** A meeting has the microphone: how to leave it before a call begins. */
let leaveOther: (() => void) | null = null;
export const busyElsewhere = (leave: (() => void) | null) => {
  leaveOther = leave;
};
export const freeMicrophone = () => leaveOther?.();
