import { useSyncExternalStore } from 'react';
import { loadRing, lockNote, openNote } from '../crypto/keyring';
import { toBase64, fromBase64, randomBytes, type Bytes } from '../crypto/primitives';
import { DEVICE, fetchIceServers, joinCall, leaveCall, leaveOnClose, readCall, sendNote, startCall } from './calls.service';
import type { CallNote, CallNow, CallView, Nudge, Remote, Signal } from './calls.types';
import { mediaProblem, openCamera, openMicrophone } from './media';
import { Peer } from './peer';

const BUSY_MS = 1_500;
const CALM_MS = 5_000;
const GOODBYE_MS = 2_500;

/** Everything of the call this page is in. There is never more than one. */
interface Running {
  key: Bytes;
  worker: Worker;
  peers: Map<string, Peer>;
  servers: Promise<RTCIceServer[]>;
  after: number;
  /** Notes that came live, so they are not read twice. */
  done: Set<number>;
  timer: number | undefined;
  reading: boolean;
  again: boolean;
  wake: { release(): Promise<void> } | null;
}

let now: CallNow | null = null;
let run: Running | null = null;
let early: { id: string; servers: Promise<RTCIceServer[]> } | null = null;
const listeners = new Set<() => void>();
const show = (next: Partial<CallNow>) => {
  if (!now) return;
  now = { ...now, ...next };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useCallNow = (): CallNow | null => useSyncExternalStore(subscribe, () => now);
export const inCall = () => run !== null;

/** While it rings: the addresses and keys are there when somebody answers. */
export function prepareCall({ id, unit_key: unitKey }: CallView): void {
  if (early?.id === id) return;
  early = { id, servers: fetchIceServers() };
  void loadRing(unitKey).catch(() => undefined);
}

// Microphone and camera ---------------------------------------------------------------------------

function watchTrack(track: MediaStreamTrack): void {
  // A phone call or another app took the microphone: take it back when it ends.
  track.onended = () => {
    if (run && now?.local.getTracks().includes(track) && track.kind === 'audio') void openMicrophone().then((s) => swap('audio', s.getAudioTracks()[0]), () => show({ mic: false }));
    else if (run && track.kind === 'video') void setCamera(false);
  };
}
async function swap(kind: 'audio' | 'video', track: MediaStreamTrack | null): Promise<void> {
  if (!now || !run) return track?.stop();
  const old = now.local.getTracks().filter((t) => t.kind === kind);
  old.forEach((t) => t.stop());
  const rest = now.local.getTracks().filter((t) => t.kind !== kind);
  if (track) {
    watchTrack(track);
    if (kind === 'audio') track.enabled = now.mic;
  }
  show({ local: new MediaStream(track ? [...rest, track] : rest) });
  await Promise.all([...run.peers.values()].map((p) => p.replace(kind, track)));
}

const tell = (signal: Signal) => run?.peers.forEach((_, device) => void send(device, signal));
const about = () => ({ mic: now?.mic ?? false, cam: now?.cam ?? false });

export function setMicrophone(on: boolean): void {
  now?.local.getAudioTracks().forEach((t) => (t.enabled = on));
  show({ mic: on });
  tell({ t: 'state', ...about() });
}

export async function setCamera(on: boolean, back = now?.back ?? false): Promise<void> {
  try {
    // Many phones open one camera at a time.
    now?.local.getVideoTracks().forEach((t) => t.stop());
    const track = on ? (await openCamera(back)).getVideoTracks()[0] : null;
    show({ cam: on, back, notice: null });
    await swap('video', track);
  } catch (err) {
    show({ cam: false, notice: mediaProblem(err, 'camera') });
    await swap('video', null);
  }
  tell({ t: 'state', ...about() });
}

// Notes between the pages -------------------------------------------------------------------------

async function send(to: string, signal: Signal): Promise<void> {
  const view = now?.view;
  if (!view) return;
  const id = crypto.randomUUID();
  await sendNote(view.id, to, id, await lockNote(view.unit_key, id, JSON.stringify([view.id, DEVICE, to, signal])));
}

const setRemote = (device: string, next: Partial<Remote>) => show({ remotes: (now?.remotes ?? []).map((r) => (r.device === device ? { ...r, ...next } : r)) });

async function meetPeople(state: CallView): Promise<void> {
  const mine = run;
  if (!mine) return;
  const me = state.people.find((p) => p.device === DEVICE);
  const others = state.people.filter((p) => p.state === 'in' && p.device && p.device !== DEVICE);
  for (const [device, peer] of mine.peers) {
    if (others.some((p) => p.device === device)) continue;
    peer.close();
    mine.peers.delete(device);
    show({ remotes: (now?.remotes ?? []).filter((r) => r.device !== device) });
  }
  const fresh = others.filter((p) => !mine.peers.has(p.device as string));
  if (fresh.length) {
    const servers = await mine.servers;
    if (run !== mine) return;
    for (const p of fresh) {
      const device = p.device as string;
      const peer = new Peer({
        device,
        offers: (me?.joined_at ?? '') > (p.joined_at ?? ''),
        servers,
        worker: mine.worker,
        tracks: () => ({ audio: now?.local.getAudioTracks()[0] ?? null, video: now?.local.getVideoTracks()[0] ?? null }),
        about: () => ({ key: toBase64(mine.key), ...about() }),
        send: (signal) => send(device, signal),
        onTheirs: ({ key, mic, cam }) => {
          if (key) mine.worker.postMessage({ key: { side: device, raw: fromBase64(key).buffer } });
          setRemote(device, { mic, cam });
        },
        onLink: (link) => {
          setRemote(device, { link });
          if (link === 'open') {
            if (now?.stage !== 'connected') show({ stage: 'connected', since: Date.now() });
            void peer.limit(mine.peers.size);
          }
          plan();
        },
      });
      mine.peers.set(device, peer);
      show({ remotes: [...(now?.remotes ?? []), { device, userId: p.user_id, stream: peer.stream, link: 'connecting', mic: true, cam: false }] });
    }
  }
  mine.peers.forEach((p) => void p.limit(mine.peers.size));
}

/** Notes are opened one after the other: an address must not overtake the offer it belongs to. */
let reader: Promise<void> = Promise.resolve();
function readNotes(state: CallView, notes: CallNote[]): Promise<void> {
  reader = reader.then(() => openNotes(state, notes)).catch(() => undefined);
  return reader;
}
async function openNotes(state: CallView, notes: CallNote[]): Promise<void> {
  for (const note of notes) {
    if (!run || run.done.has(note.id)) continue;
    const peer = run.peers.get(note.from_device);
    const person = state.people.find((p) => p.device === note.from_device);
    if (!peer || person?.user_id !== note.from_user) continue;
    run.done.add(note.id);
    try {
      const text = await openNote({ id: note.note_id, unit_key: state.unit_key, sender_id: note.from_user, body: note.body });
      const [id, from, to, signal] = JSON.parse(text) as [string, string, string, Signal];
      // Written for this call and this device, not brought here from another one.
      if (id === state.id && from === note.from_device && to === DEVICE) void peer.handle(signal);
    } catch (err) {
      console.warn('Call note refused:', err);
    }
  }
}

export function takeNudge({ call, to, note }: Nudge): void {
  const view = now?.view;
  if (!run || !view) return;
  if (note && call === view.id && to === DEVICE && run.peers.has(note.from_device)) void readNotes(view, [note]);
  else if (!note || to === DEVICE) void readCallNow();
}

function endedText(view: CallView): string {
  if (view.answered) return 'Call ended';
  return view.people.some((p) => p.state === 'declined') ? 'Declined' : 'No answer';
}

/** Asks what is new. Called by the live signal, and by a timer in case that is down. */
export async function readCallNow(): Promise<void> {
  const mine = run;
  if (!mine || !now?.view) return;
  if (mine.reading) {
    mine.again = true;
    return;
  }
  mine.reading = true;
  try {
    do {
      mine.again = false;
      const state = await readCall(now.view.id, mine.after);
      if (run !== mine) return;
      if (state.ended) return finish(endedText(state));
      if (!state.here) return finish('This call goes on where you joined last.');
      show({ view: state });
      await meetPeople(state);
      await readNotes(state, state.notes);
      for (const note of state.notes) mine.after = Math.max(mine.after, note.id);
    } while (mine.again && run === mine);
  } catch (err) {
    if (run === mine && (err as { code?: string }).code === '42501') finish('You are no longer in this chat.');
  } finally {
    mine.reading = false;
    plan();
  }
}
function plan(): void {
  if (!run) return;
  window.clearTimeout(run.timer);
  const calm = now?.stage === 'connected' && now.remotes.every((r) => r.link === 'open');
  run.timer = window.setTimeout(() => void readCallNow(), calm ? CALM_MS : BUSY_MS);
}

// Start and end -----------------------------------------------------------------------------------

const onClose = () => now?.view && leaveOnClose(now.view.id);
async function stayAwake(): Promise<void> {
  if (!run || document.visibilityState !== 'visible') return;
  run.wake = await (navigator as { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen').catch(() => null) ?? null;
}

function finish(notice: string | null): void {
  const mine = run;
  if (!mine) return;
  run = null;
  early = null;
  window.clearTimeout(mine.timer);
  mine.peers.forEach((p) => p.close());
  mine.worker.terminate();
  void mine.wake?.release().catch(() => undefined);
  now?.local.getTracks().forEach((t) => {
    t.onended = null;
    t.stop();
  });
  window.removeEventListener('pagehide', onClose);
  document.removeEventListener('visibilitychange', stayAwake);
  show({ stage: 'ended', notice, remotes: [], local: new MediaStream() });
  const last = now;
  window.setTimeout(() => {
    // Only this goodbye goes away, not a call begun in the meantime.
    if (run || now !== last) return;
    now = null;
    listeners.forEach((l) => l());
  }, GOODBYE_MS);
}

async function enter(unitKey: string, video: boolean, known: CallView | null, open: () => Promise<CallView>): Promise<void> {
  if (run) return;
  const mine: Running = {
    key: randomBytes(32),
    worker: new Worker(new URL('./frames.worker.ts', import.meta.url), { type: 'module' }),
    peers: new Map(),
    servers: Promise.resolve([]),
    after: 0,
    done: new Set(),
    timer: undefined,
    reading: false,
    again: false,
    wake: null,
  };
  run = mine;
  now = { view: known, unitKey, video, stage: 'starting', since: null, mic: true, cam: false, back: false, local: new MediaStream(), remotes: [], notice: null };
  show({});
  mine.worker.postMessage({ key: { side: 'send', raw: mine.key.slice().buffer } });
  let entered: string | null = null;
  try {
    const microphone = openMicrophone().catch((err: unknown) => {
      throw new Error(mediaProblem(err, 'microphone'));
    });
    // Somebody who answers has the call waiting: enter while the microphone opens. Nobody is rung before it is open.
    const entering = known ? open() : microphone.then(open);
    entering.then((view) => (entered = view.id), () => undefined);
    const sound = await microphone;
    if (run !== mine) {
      sound.getTracks().forEach((t) => t.stop());
      return void entering.then((view) => leaveCall(view.id)).catch(() => undefined);
    }
    sound.getAudioTracks().forEach(watchTrack);
    show({ local: sound });
    // The camera must not hold up the call: it joins as soon as it is open.
    if (video) void setCamera(true);
    const view = await entering;
    if (run !== mine) return void leaveCall(view.id).catch(() => undefined);
    mine.servers = early?.id === view.id ? early.servers : fetchIceServers();
    show({ view, stage: 'waiting' });
    window.addEventListener('pagehide', onClose);
    document.addEventListener('visibilitychange', stayAwake);
    void stayAwake();
    await meetPeople(view);
    await readCallNow();
  } catch (err) {
    if (entered) void leaveCall(entered).catch(() => undefined);
    if (run === mine) finish(err instanceof Error ? err.message : 'The call could not be started.');
  }
}

export const beginCall = (unitKey: string, video: boolean) => enter(unitKey, video, null, () => startCall(unitKey, video));
export const answerCall = (view: CallView, video: boolean) => enter(view.unit_key, video, view, () => joinCall(view.id));

export function hangUp(): void {
  const id = now?.view?.id;
  if (id && run) void leaveCall(id).catch(() => undefined);
  finish('Call ended');
}
