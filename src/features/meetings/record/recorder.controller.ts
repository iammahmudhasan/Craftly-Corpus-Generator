import { useSyncExternalStore } from 'react';
import { holdAppReload } from '../../appUpdate';
import { announceRecording } from '../meetings.service';
import { room } from '../room/roomStore';
import type { Live } from '../room/live.types';
import { live, self, wantMedia } from '../room/session';
import type { FromWorker, RecordNow, ToWorker } from './record.types';
import { mixSound, type Mixer } from './recordSound';
import { paintMeeting, type Painter } from './recordPicture';
import { download, removeSaved, sweepSaved } from './savedFiles';
import { recordingName } from './scene';

const LOCK = 'craftly-recording';
const LEAST_ROOM = 300_000_000;
const CHECK_MS = 1_000;

let now: RecordNow = { state: 'off', since: 0, bytes: 0, problem: null, saved: [] };
const listeners = new Set<() => void>();
const show = (next: Partial<RecordNow>) => {
  now = { ...now, ...next };
  listeners.forEach((l) => l());
};
export const useRecording = (): RecordNow =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  }, () => now);

export const canRecord = (): boolean => typeof VideoEncoder === 'function' && typeof AudioWorkletNode === 'function' && 'getDirectory' in (navigator.storage ?? {});

interface Run {
  user: string;
  meet: Live;
  worker: Worker;
  painter: Painter | null;
  mixer: Mixer | null;
  timer: number;
  release: () => void;
}
let run: Run | null = null;

const makeWorker = () => new Worker(new URL('./record.worker.ts', import.meta.url), { type: 'module' });
const order = (worker: Worker, message: ToWorker, move: Transferable[] = []) => worker.postMessage(message, move);
const warn = (e: BeforeUnloadEvent) => e.preventDefault();

/** Held while this browser records, so that another tab does not take the file for a left-over one. */
const hold = () =>
  new Promise<(() => void) | null>((resolve) => {
    void navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => (lock ? new Promise<void>((free) => resolve(free)) : resolve(null)));
  });

/** What is to be heard: every voice, this one too, and the sound that goes with a screen. */
const voices = (mine: Run): MediaStreamTrack[] => [
  ...[...(room?.tracks ?? [])].filter(([name]) => /( mic| sound)$/.test(name)).map(([, track]) => track),
  ...(mine.meet.mic ? [mine.meet.mic] : []),
  ...(room?.localScreen?.getAudioTracks() ?? []),
];

export async function startRecording(): Promise<void> {
  const meet = live;
  const me = self();
  if (!meet || !room || !me?.host || run || now.state !== 'off') return;
  show({ state: 'starting', problem: null, bytes: 0 });
  const free = await hold();
  if (!free) return show({ state: 'off', problem: 'Another tab is recording already.' });
  const mine: Run = { user: me.user_id, meet, worker: makeWorker(), painter: null, mixer: null, timer: 0, release: free };
  run = mine;
  holdAppReload(true);
  try {
    const { quota = 0, usage = 0 } = await navigator.storage.estimate();
    if (quota - usage < LEAST_ROOM) throw new Error('There is too little free storage on this device for a recording.');
    void navigator.storage.persist?.().catch(() => undefined);
    const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
    const size = phone ? { width: 1280, height: 720, fps: 15, bitrate: 1_000_000 } : { width: 1600, height: 900, fps: 20, bitrate: 1_800_000 };
    let began = 0;
    mine.mixer = await mixSound((piece) => began && order(mine.worker, { sound: piece, at: (performance.now() - began) / 1000 }, [piece.buffer]));
    mine.painter = paintMeeting(size.width, size.height, (want) => {
      meet.filmed = want;
      wantMedia();
    });
    // The others are told first, then it begins.
    await announceRecording(meet.id, true);
    if (run !== mine || live !== meet) throw new Error('The meeting is over.');
    meet.stop.push(() => stopRecording());
    window.addEventListener('beforeunload', warn);
    const { painter, mixer, worker } = mine;
    worker.onerror = () => ended(mine, 'The recording could not go on.');
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if ('tick' in data) {
        if (run !== mine || now.state !== 'on') return;
        painter.paint();
        const frame = new VideoFrame(painter.canvas, { timestamp: Math.round((performance.now() - began) * 1000) });
        order(worker, { frame }, [frame]);
      } else if ('ready' in data) {
        began = performance.now();
        show({ state: 'on', since: Date.now() });
      } else if ('bytes' in data) show({ bytes: data.bytes });
      else if ('failed' in data) {
        if (now.state === 'starting') ended(mine, data.failed);
        else {
          show({ problem: data.failed });
          stopRecording();
        }
      } else if ('done' in data) void saved(mine, data.done);
    };
    const tend = () => {
      if (!self()?.host) return stopRecording();
      mixer.wake();
      mixer.hear(voices(mine));
    };
    mixer.hear(voices(mine));
    mine.timer = window.setInterval(tend, CHECK_MS);
    order(worker, { start: { folder: mine.user, name: recordingName(room.title, new Date()), ...size, rate: mixer.rate } });
  } catch (err) {
    ended(mine, err instanceof Error ? err.message : 'The recording could not begin.');
  }
}

/** Nothing more is taken; the worker finishes the file. */
function putDown(mine: Run): void {
  window.clearInterval(mine.timer);
  mine.mixer?.close();
  mine.painter?.close();
  mine.mixer = mine.painter = null;
  mine.meet.filmed = new Map();
  if (live !== mine.meet) return;
  wantMedia();
  void announceRecording(mine.meet.id, false).catch(() => undefined);
}

export function stopRecording(): void {
  const mine = run;
  if (!mine || now.state === 'saving') return;
  if (now.state === 'starting') return ended(mine, null);
  show({ state: 'saving' });
  putDown(mine);
  order(mine.worker, { stop: true });
}

function ended(mine: Run, problem: string | null): void {
  if (run !== mine) return;
  run = null;
  if (now.state !== 'saving') putDown(mine);
  mine.worker.terminate();
  mine.release();
  window.removeEventListener('beforeunload', warn);
  holdAppReload(false);
  show({ state: 'off', problem: problem ?? now.problem });
}

async function saved(mine: Run, name: string | null): Promise<void> {
  if (name) {
    await give(mine.user, name);
    show({ saved: [name, ...now.saved] });
  }
  ended(mine, null);
}
const give = (user: string, name: string) => download(user, name).catch(() => show({ problem: 'The browser did not take the file. Press Download.' }));

let owner = '';
export const downloadAgain = (name: string): void => void give(owner, name);
export function putAway(name: string): void {
  show({ saved: now.saved.filter((n) => n !== name), problem: null });
}
export async function deleteSaved(name: string): Promise<void> {
  await removeSaved(owner, name).catch(() => undefined);
  putAway(name);
}
export const clearProblem = () => show({ problem: null });

/** At the beginning of a visit: finishes a recording that a crash interrupted, and offers it. */
export async function findLeftOver(user: string): Promise<void> {
  owner = user;
  if (!canRecord()) return;
  const { unfinished } = await sweepSaved(user);
  if (!unfinished) return;
  const free = await hold();
  if (!free) return;
  const worker = makeWorker();
  const over = () => {
    worker.terminate();
    free();
  };
  worker.onerror = over;
  worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
    if ('recovered' in data) show({ saved: [...data.recovered, ...now.saved] });
    over();
  };
  order(worker, { recover: { folder: user } });
}
