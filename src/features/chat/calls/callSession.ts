import { loadRing, openNote } from '../crypto/keyring';
import { toBase64, fromBase64, randomBytes } from '../crypto/primitives';
import { DEVICE, fetchIceServers, joinCall, leaveCall, leaveOnClose, readCall, reportCall, startCall } from './calls.service';
import type { CallNote, CallNow, CallView, Nudge, Remote, Signal } from './calls.types';
import { about, addMicrophone, devicesChanged, fit, send, setCamera, watchTrack } from './callMedia';
import { freeMicrophone, inCall, now, run, setNow, setRun, show, type Running } from './callStore';
import { mediaProblem } from './media';
import { Peer } from './peer';
import { openFor, soundWaits } from './route';

const BUSY_MS = 1_500;
const CALM_MS = 5_000;
const GOODBYE_MS = 2_500;

let early: { id: string; servers: Promise<RTCIceServer[]> } | null = null;

/** While it rings: the addresses and keys are there when somebody answers. */
export function prepareCall({ id, unit_key: unitKey }: CallView): void {
  if (early?.id === id) return;
  early = { id, servers: fetchIceServers() };
  void loadRing(unitKey).catch(() => undefined);
}

// Notes between the pages -------------------------------------------------------------------------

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
    // The clock runs from the answer, not from when the networks have agreed.
    show({ stage: 'connected', since: now?.since ?? Date.now() });
    mine.begun ??= performance.now();
    const servers = await mine.servers;
    if (run !== mine) return;
    for (const p of fresh) {
      const device = p.device as string;
      const peer = new Peer({
        device,
        offers: (me?.joined_at ?? '') > (p.joined_at ?? ''),
        servers,
        fresh: () => (mine.servers = fetchIceServers()),
        worker: mine.worker,
        tracks: () => ({ audio: now?.local.getAudioTracks()[0] ?? null, video: now?.local.getVideoTracks()[0] ?? null }),
        about: () => ({ key: toBase64(mine.key), ...about() }),
        send: (signal) => send(device, signal),
        onTheirs: ({ key, mic, cam, screen = false }) => {
          if (key) mine.worker.postMessage({ key: { side: device, raw: fromBase64(key).buffer } });
          setRemote(device, { mic, cam, screen });
        },
        onLink: (link) => {
          setRemote(device, { link });
          if (link === 'open') {
            void report(peer);
            fit();
          }
          plan();
        },
      });
      mine.peers.set(device, peer);
      show({ remotes: [...(now?.remotes ?? []), { device, userId: p.user_id, stream: peer.stream, link: 'connecting', mic: true, cam: false, screen: false }] });
    }
  }
  fit();
}

/** Once a call: how long the connection took. */
let reported: Running | null = null;
async function report(peer: Peer | null): Promise<void> {
  const mine = run;
  const id = now?.view?.id;
  if (!mine || !id || mine.begun === null || reported === mine) return;
  reported = mine;
  const ms = performance.now() - mine.begun;
  await reportCall(id, ms, peer ? await peer.path().catch(() => 'direct' as const) : 'none').catch(() => undefined);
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
      if (id !== state.id || from !== note.from_device || to !== DEVICE) continue;
      // What was on earlier, arriving late.
      if (signal.t === 'state' && note.id < (run?.told.get(from) ?? 0)) continue;
      if (signal.t === 'state') run?.told.set(from, note.id);
      void peer.handle(signal);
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
  const calm = now?.stage === 'connected' && now.remotes.length > 0 && now.remotes.every((r) => r.link === 'open');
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
  void report(null);
  setRun(null);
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
  navigator.mediaDevices.removeEventListener('devicechange', devicesChanged);
  document.removeEventListener('visibilitychange', stayAwake);
  show({ stage: 'ended', notice, remotes: [], local: new MediaStream() });
  const last = now;
  window.setTimeout(() => {
    // Only this goodbye goes away, not a call begun in the meantime.
    if (run || now !== last) return;
    setNow(null);
  }, GOODBYE_MS);
}

const takeEarly = (id: string) => (early?.id === id ? early.servers : fetchIceServers());

async function enter(unitKey: string, to: CallNow['to'], video: boolean, known: CallView | null, open: () => Promise<CallView>): Promise<void> {
  if (inCall()) return;
  freeMicrophone();
  const mine: Running = {
    key: randomBytes(32),
    worker: new Worker(new URL('./frames.worker.ts', import.meta.url), { type: 'module' }),
    peers: new Map(),
    servers: Promise.resolve([]),
    after: 0,
    done: new Set(),
    told: new Map(),
    timer: undefined,
    begun: null,
    reading: false,
    again: false,
    wake: null,
  };
  setRun(mine);
  setNow({ route: null, ear: false, audible: !known || !soundWaits(), view: known, to, unitKey, video, stage: 'starting', since: null, mic: !known, cam: false, screen: false, back: false, local: new MediaStream(), remotes: [], notice: null });
  mine.worker.postMessage({ key: { side: 'send', raw: mine.key.slice().buffer } });
  let entered: string | null = null;
  try {
    if (!known) {
      // Nobody is rung by somebody who cannot speak.
      const asking = window.setTimeout(() => run === mine && show({ notice: 'Allow the microphone to call.' }), 700);
      const { track, ...heard } = await openFor(video ? 'speaker' : 'quiet')
        .catch((err: unknown) => {
          throw new Error(mediaProblem(err, 'microphone'));
        })
        .finally(() => window.clearTimeout(asking));
      if (run !== mine) return track.stop();
      watchTrack(track);
      show({ local: new MediaStream([track]), notice: null, ...heard });
    }
    // Whoever answers is connected at once; a question about the microphone must not hold that up.
    else void addMicrophone().then(() => (video && run === mine ? setCamera(true) : undefined));
    if (video && !known) void setCamera(true);
    const view = await open();
    entered = view.id;
    if (run !== mine) return void leaveCall(view.id).catch(() => undefined);
    mine.servers = takeEarly(view.id);
    show({ view, stage: 'waiting' });
    window.addEventListener('pagehide', onClose);
    navigator.mediaDevices.addEventListener('devicechange', devicesChanged);
    document.addEventListener('visibilitychange', stayAwake);
    void stayAwake();
    await meetPeople(view);
    await readCallNow();
  } catch (err) {
    if (entered) void leaveCall(entered).catch(() => undefined);
    if (run === mine) finish(err instanceof Error ? err.message : 'The call could not be started.');
  }
}

export const beginCall = (unitKey: string, to: CallNow['to'], video: boolean) => enter(unitKey, to, video, null, () => startCall(unitKey, video));
export const answerCall = (view: CallView, video: boolean) => enter(view.unit_key, { name: view.group_name ?? '', title: null }, video, view, () => joinCall(view.id));

export function hangUp(): void {
  const id = now?.view?.id;
  if (id && run) void leaveCall(id).catch(() => undefined);
  finish('Call ended');
}
