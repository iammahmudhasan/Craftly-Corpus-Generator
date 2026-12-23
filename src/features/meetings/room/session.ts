import { onSignal } from '../../../lib/live';
import { busyElsewhere, inCall, mediaProblem } from '../../chat';
import { asHost, beat, DEVICE, enterMeeting, leaveMeeting, leaveOnClose, mediaOf, readMeeting, type Media } from '../meetings.service';
import type { MeetKey, MeetNote, MeetPerson, MeetSignal, MeetState } from '../meetings.types';
import { indexOf, keyTurn, makeKey, openKey, openNote, safetyDigits, type OpenKey } from './meetKey';
import { Receiver, type Want } from './receiver';
import type { Size } from './layout';
import { inside, room, setRoom, show } from './roomStore';
import { Sender, type Sent } from './sender';
import { listenTo, stayAwake } from './voices';

const BEAT_MS = 10_000;
const WAIT_MS = 4_000;
/** The others get a new key before the first frame with it arrives. */
const SWITCH_MS = 900;
const GOODBYE_MS = 2_500;

export interface Live {
  id: string;
  media: Media;
  worker: Worker;
  servers: Promise<RTCIceServer[]>;
  senders: Map<Sent, Sender>;
  /** The cameras a recording of this page needs, besides those on the screen. */
  filmed: Map<string, Size>;
  receiver: Receiver;
  mic: MediaStreamTrack | null;
  rev: number;
  after: number;
  keys: Map<string, OpenKey>;
  key: OpenKey | null;
  /** The newest key of the meeting, also when it was made before this page came. The next one follows it. */
  newest: { id: string; seq: number } | null;
  /** Everybody seen in this meeting; only they can make its keys. */
  identities: Set<string>;
  timers: { beat?: number; key?: number; use?: number; level?: number };
  reading: Promise<void> | null;
  notes: Set<string>;
  /** When each connection was last made anew, and how often lately. */
  tries: Map<Sent, { at: number; n: number }>;
  stop: (() => void)[];
}
export let live: Live | null = null;

// People and keys ---------------------------------------------------------------------------------

export const others = () => inside(room?.people ?? []).filter((p) => p.device && p.device !== DEVICE);
export const self = (): MeetPerson | undefined => room?.people.find((p) => p.device === DEVICE);

/** Asks for the voices of everybody, and the pictures that are on the screen. */
export function wantMedia(): void {
  if (!live || !room) return;
  const list: Want[] = [];
  for (const p of others()) {
    const device = p.device as string;
    if (p.mic_v) list.push({ device, kind: 'mic', v: p.mic_v, rid: 'a' });
    const sizes = [room.seen.get(device), live.filmed.get(device)].filter((s) => s !== undefined).sort();
    const size = sizes[0];
    if (p.cam_v && size) list.push({ device, kind: 'cam', v: p.cam_v, rid: size });
    if (p.screen_v) {
      list.push({ device, kind: 'screen', v: p.screen_v, rid: 'a' });
      if (p.screen_sound) list.push({ device, kind: 'sound', v: p.screen_v, rid: 'a' });
    }
  }
  live.receiver.want(list);
}

function peopleChanged(people: MeetPerson[]): void {
  const mine = live;
  if (!mine) return;
  people.forEach((p) => p.identity && mine.identities.add(p.identity));
  show({ people });
  wantMedia();
  planKey();
}

function planKey(): void {
  const mine = live;
  if (!mine || !room || room.stage !== 'in') return;
  window.clearTimeout(mine.timers.key);
  const wait = keyTurn(room.people, mine.key?.devices ?? []);
  show({ locked: wait === null && mine.key !== null });
  if (wait === null) return;
  mine.timers.key = window.setTimeout(() => {
    void makeKey(mine.id, inside(room?.people ?? []), mine.newest?.id ?? null)
      .catch((err: unknown) => {
        console.warn('Meeting key:', err);
        return false;
      })
      .then((done) => {
        if (live !== mine || done) return;
        // Somebody was faster. Many who come at once do not all try again together.
        window.setTimeout(() => live === mine && void read(), 150 + Math.random() * 600);
      });
  }, wait);
}

async function takeKey(key: MeetKey | null): Promise<void> {
  const mine = live;
  if (!mine || !key) return;
  if (!mine.newest || key.seq > mine.newest.seq) mine.newest = { id: key.id, seq: key.seq };
  if ((mine.key && key.seq <= mine.key.seq) || !key.devices.includes(DEVICE)) return;
  try {
    if (!mine.identities.has(key.made_by)) throw new Error('Made by somebody who is not in the meeting.');
    const open = await openKey(mine.id, key);
    if (live !== mine || (mine.key && open.seq <= mine.key.seq)) return;
    const first = mine.key === null;
    mine.key = open;
    mine.keys.set(open.id, open);
    mine.worker.postMessage({ key: { index: indexOf(open.seq), raw: open.raw.slice().buffer } });
    window.clearTimeout(mine.timers.use);
    mine.timers.use = window.setTimeout(() => mine.worker.postMessage({ use: indexOf(open.seq) }), first ? 0 : SWITCH_MS);
    const digits = await safetyDigits(open);
    if (live === mine && mine.key === open) show({ digits });
  } catch (err) {
    console.warn('Meeting key refused:', err);
  }
  planKey();
}

// What arrives ------------------------------------------------------------------------------------

async function takeNotes(notes: MeetNote[]): Promise<void> {
  const mine = live;
  if (!mine) return;
  for (const n of notes) {
    if (n.id) mine.after = Math.max(mine.after, n.id);
    if (mine.notes.has(n.note_id)) continue;
    const key = mine.keys.get(n.body.split('.')[1]);
    if (!key) continue;
    mine.notes.add(n.note_id);
    try {
      const [kind, text] = JSON.parse(await openNote(mine.id, key, n.note_id, n.from_user, n.body)) as [string, string];
      if (live !== mine || !room) return;
      if (kind === 'emoji') popEmoji(n.note_id, n.from_user, text);
      else if (kind === 'text') show({ lines: [...room.lines, { id: n.note_id, from: n.from_user, text, at: n.at }], unread: room.unread + (n.from_user === self()?.user_id ? 0 : 1) });
    } catch (err) {
      console.warn('Meeting note refused:', err);
    }
  }
}
export function popEmoji(id: string, from: string, emoji: string): void {
  if (!room) return;
  show({ emojis: [...room.emojis, { id, from, emoji: emoji.slice(0, 16) }].slice(-20) });
  window.setTimeout(() => room && show({ emojis: room.emojis.filter((e) => e.id !== id) }), 4_000);
}

async function take(state: MeetState): Promise<void> {
  const mine = live;
  if (!mine || !room) return;
  if (state.ended) return finish('The meeting has ended');
  if (state.state === 'waiting') return;
  if (state.state !== 'in') return finish(state.state === 'removed' ? (room.stage === 'waiting' ? 'The host did not let you in' : 'The host took you out of the meeting') : 'You joined this meeting on another device');
  if (state.rev < mine.rev) return;
  mine.rev = state.rev;
  const first = room.stage !== 'in';
  show({ stage: 'in', title: state.title, code: state.code, begunAt: state.begun_at, rules: state.rules });
  peopleChanged(state.people);
  await takeKey(state.key);
  if (first) await begin(mine);
}

/** The whole state again: at the beginning, and when a change was missed. */
export function read(): Promise<void> {
  const mine = live;
  if (!mine) return Promise.resolve();
  mine.reading ??= readMeeting(mine.id)
    .then(async (state) => {
      mine.reading = null;
      if (live === mine) await take(state);
    })
    .catch((err: unknown) => {
      mine.reading = null;
      if ((err as { code?: string }).code === '42501' && live === mine) finish('You are no longer in this meeting');
    });
  return mine.reading;
}

function takeSignal(signal: MeetSignal): void {
  const mine = live;
  if (!mine || !room || signal.meet !== mine.id) return;
  if (signal.look) return void read();
  if (signal.mute && room.mic) {
    void import('./controls').then((c) => c.setMic(false));
    show({ notice: 'A host muted you.' });
  }
  if (signal.stop_screen) void import('./controls').then((c) => c.stopScreen('A host stopped your screen.'));
  if (signal.note) return void takeNotes([signal.note]);
  if (signal.rev === undefined || room.stage !== 'in' || signal.rev <= mine.rev) return;
  if (signal.ended) return finish('The host ended the meeting');
  if (signal.rev !== mine.rev + 1) return void read();
  mine.rev = signal.rev;
  if (signal.rules) show({ rules: signal.rules });
  if (signal.person) {
    const p = signal.person;
    const mineNow = p.device === DEVICE || p.user_id === self()?.user_id;
    if (mineNow && p.device !== DEVICE) return void read();
    const rest = room.people.filter((x) => x.user_id !== p.user_id);
    peopleChanged(p.state === 'in' || p.state === 'waiting' ? [...rest, p].sort((a, b) => a.joined_at.localeCompare(b.joined_at)) : rest);
  }
  if (signal.key) void takeKey(signal.key);
}

function plan(): void {
  const mine = live;
  if (!mine) return;
  window.clearTimeout(mine.timers.beat);
  mine.timers.beat = window.setTimeout(async () => {
    try {
      const answer = await beat(mine.id, mine.after);
      if (live !== mine) return;
      if (answer.state !== 'in' || room?.stage !== 'in') await read();
      else {
        await takeNotes(answer.notes);
        if (answer.rev > mine.rev) await read();
      }
    } catch (err) {
      if ((err as { code?: string }).code === '42501' && live === mine) return finish('You are no longer in this meeting');
    }
    plan();
  }, room?.stage === 'in' ? BEAT_MS : WAIT_MS);
}

// Sending -----------------------------------------------------------------------------------------

/** Sends tracks of one kind; when the connection breaks, over a new one. */
export async function send(kind: Sent, tracks: () => MediaStreamTrack[]): Promise<void> {
  const mine = live;
  if (!mine || room?.stage !== 'in') return;
  mine.senders.get(kind)?.close();
  const list = tracks();
  if (!list.length) return void mine.senders.delete(kind);
  const sender = new Sender(kind, list, await mine.servers, mine.worker, mine.media, () => again());
  const before = mine.tries.get(kind);
  const again = () => {
    if (live !== mine || mine.senders.get(kind) !== sender) return;
    const n = before && Date.now() - before.at < 60_000 ? before.n + 1 : 0;
    mine.tries.set(kind, { at: Date.now(), n });
    window.setTimeout(() => live === mine && mine.senders.get(kind) === sender && void send(kind, tracks), Math.min(15_000, 1_000 * 2 ** n));
  };
  if (live !== mine) return sender.close();
  mine.senders.set(kind, sender);
  await sender.start().catch((err: unknown) => {
    console.warn(`Meeting ${kind}:`, err);
    if ((err as { status?: number }).status === 403) return show({ notice: (err as Error).message });
    again();
  });
}
export function stopSending(kind: Sent): void {
  live?.senders.get(kind)?.close();
  live?.senders.delete(kind);
}

async function begin(mine: Live): Promise<void> {
  window.clearInterval(mine.timers.level);
  mine.timers.level = listenTo(mine, () => live === mine);
  mine.servers = mine.media.ice().catch(() => [{ urls: 'stun:stun.cloudflare.com:3478' }]);
  void send('mic', () => (mine.mic ? [mine.mic] : []));
  void send('cam', () => room?.localCam?.getVideoTracks() ?? []);
  wantMedia();
}

// Coming and going --------------------------------------------------------------------------------

export interface Coming {
  id: string;
  code: string;
  title: string;
  mic: MediaStreamTrack | null;
  cam: MediaStreamTrack | null;
  back: boolean;
  micOn: boolean;
}

const onClose = () => live && leaveOnClose(live.id);

export async function enter(c: Coming): Promise<void> {
  if (live) leave();
  if (inCall()) throw new Error('End your call first.');
  const worker = new Worker(new URL('./frames.worker.ts', import.meta.url), { type: 'module' });
  const media = mediaOf(c.id);
  const mine: Live = {
    id: c.id, media, worker, servers: Promise.resolve([]), senders: new Map(), filmed: new Map(), mic: c.mic, rev: 0, after: 0, keys: new Map(), key: null, newest: null, identities: new Set(), timers: {}, reading: null, notes: new Set(), tries: new Map(), stop: [],
    receiver: new Receiver(() => mine.servers, worker, media, (tracks) => live === mine && show({ tracks }), (linked) => live === mine && show({ linked })),
  };
  live = mine;
  if (c.mic) c.mic.enabled = c.micOn;
  setRoom({
    id: c.id, code: c.code, title: c.title, stage: 'entering', begunAt: null, people: [], rules: { locked: false, lobby: true, members_share: true }, mic: c.micOn && c.mic !== null, cam: c.cam !== null, back: c.back, screen: false,
    localCam: c.cam ? new MediaStream([c.cam]) : null, localScreen: null, tracks: new Map(), speaking: [], speaker: null, lines: [], unread: 0, emojis: [], digits: null, locked: false, linked: true, notice: null, small: false, seen: new Map(),
  });
  busyElsewhere(leave);
  window.addEventListener('pagehide', onClose);
  mine.stop.push(onSignal('meet', (s) => takeSignal(s as MeetSignal)), () => window.removeEventListener('pagehide', onClose), stayAwake());
  const watch = () => document.visibilityState === 'visible' && void read();
  document.addEventListener('visibilitychange', watch);
  window.addEventListener('online', watch);
  mine.stop.push(() => document.removeEventListener('visibilitychange', watch), () => window.removeEventListener('online', watch));
  try {
    const state = await enterMeeting(c.id, room?.mic ?? false);
    if (live !== mine) return void leaveMeeting(c.id).catch(() => undefined);
    if (state.state === 'waiting') show({ stage: 'waiting' });
    plan();
    await take(state);
  } catch (err) {
    if (live === mine) finish(err instanceof Error ? err.message : mediaProblem(err, 'microphone'));
  }
}

export function finish(notice: string | null): void {
  const mine = live;
  if (!mine) return;
  live = null;
  Object.values(mine.timers).forEach((t) => window.clearTimeout(t));
  mine.stop.forEach((s) => s());
  mine.senders.forEach((s) => s.close());
  mine.receiver.close();
  mine.worker.terminate();
  mine.mic?.stop();
  for (const s of [room?.localCam, room?.localScreen]) s?.getTracks().forEach((t) => t.stop());
  busyElsewhere(null);
  if (!notice) return setRoom(null);
  show({ stage: 'ended', notice, small: false, tracks: new Map(), localCam: null, localScreen: null, people: [] });
  const last = room;
  window.setTimeout(() => room === last && setRoom(null), GOODBYE_MS);
}

export function leave(): void {
  const id = live?.id;
  finish(null);
  if (id) void leaveMeeting(id).catch(() => undefined);
}
export async function endForAll(): Promise<void> {
  const id = live?.id;
  if (!id) return;
  await asHost(id, 'end');
  finish(null);
}
