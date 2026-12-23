import { lockNote } from '../crypto/keyring';
import { openScreen } from '../../../lib/screen';
import { DEVICE, sendNote } from './calls.service';
import { now, run, show } from './callStore';
import type { Route, Signal } from './calls.types';
import { mediaProblem, openCamera } from './media';
import { moved, openFor } from './route';

/** One locked note to one page in the call. */
export async function send(to: string, signal: Signal): Promise<void> {
  const view = now?.view;
  if (!view) return;
  const id = crypto.randomUUID();
  await sendNote(view.id, to, id, await lockNote(view.unit_key, id, JSON.stringify([view.id, DEVICE, to, signal])));
}

export function watchTrack(track: MediaStreamTrack): void {
  // A phone call or another app took the microphone: take it back when it ends.
  track.onended = () => {
    if (run && now?.local.getTracks().includes(track) && track.kind === 'audio') void hearOn(now.route ?? 'quiet').then((ok) => ok || show({ mic: false }));
    // The browser's own "Stop sharing" also ends here.
    else if (run && now?.local.getTracks().includes(track)) void (now.screen ? stopScreen() : setCamera(false));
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
  if (kind === 'video') fit();
}
/** How large the own picture goes out. */
export const fit = () => run?.peers.forEach((p, _, all) => void p.limit(all.size, now?.screen ?? false));

export const about = () => ({ mic: Boolean(now?.mic && now.local.getAudioTracks().length), cam: Boolean(now?.cam || now?.screen), screen: now?.screen ?? false });
let telling: Promise<unknown> = Promise.resolve();
/** Tells everybody what is on now. One note after the other: "camera off" must not overtake the "screen on" that followed it. */
function tell(): void {
  telling = telling.then(() => Promise.all([...(run?.peers.keys() ?? [])].map((device) => send(device, { t: 'state', ...about() }).catch(() => undefined))));
}

/** Opens the microphone into a call that may already go on. Until then the others are heard. */
export async function addMicrophone(): Promise<void> {
  const mine = run;
  const asking = window.setTimeout(() => run === mine && show({ notice: 'Allow the microphone, so the others can hear you.' }), 700);
  try {
    const { track, ...heard } = await openFor(now?.video ? 'speaker' : 'quiet');
    if (run !== mine) return track.stop();
    show({ mic: true, notice: null, ...heard });
    await swap('audio', track);
  } catch (err) {
    if (run === mine) show({ mic: false, notice: mediaProblem(err, 'microphone') });
  } finally {
    window.clearTimeout(asking);
    if (run === mine) show({ audible: true });
  }
  if (run === mine) tell();
}

let turning: Promise<unknown> = Promise.resolve();
/** Moves the call to the ear or the loudspeaker, by opening the microphone that belongs to it. */
export function hearOn(route: Route): Promise<boolean> {
  const next = turning.then(async () => {
    const mine = run;
    if (!mine) return false;
    const before = now?.local.getAudioTracks() ?? [];
    // Some browsers end the old microphone when a second one opens. That is not an interruption.
    before.forEach((t) => (t.onended = null));
    try {
      const { track, ...heard } = await openFor(route);
      if (run !== mine) return track.stop(), false;
      show(heard);
      await swap('audio', track);
      return true;
    } catch {
      before.forEach(watchTrack);
      return false;
    }
  });
  turning = next;
  return next;
}
/** A headset was plugged in or pulled out. */
export async function devicesChanged(): Promise<void> {
  await turning;
  if (now?.route === 'quiet' && (await moved('quiet', now.local.getAudioTracks()[0])) && now?.route === 'quiet') await hearOn('quiet');
}

export function setMicrophone(on: boolean): void {
  if (on && now && !now.local.getAudioTracks().length) return void addMicrophone();
  now?.local.getAudioTracks().forEach((t) => (t.enabled = on));
  show({ mic: on });
  tell();
}

export async function setCamera(on: boolean, back = now?.back ?? false): Promise<void> {
  try {
    // Many phones open one camera at a time.
    now?.local.getVideoTracks().forEach((t) => t.stop());
    const track = on ? (await openCamera(back)).getVideoTracks()[0] : null;
    show({ cam: on, screen: false, back, notice: now?.mic ? null : (now?.notice ?? null) });
    await swap('video', track);
    // With a picture the phone is held in front of the face.
    if (on && now?.ear) void hearOn('speaker');
  } catch (err) {
    show({ cam: false, screen: false, notice: mediaProblem(err, 'camera') });
    await swap('video', null);
  }
  tell();
}

/** The camera was on before the screen took its place. */
let faceBefore = false;
/** The screen goes where the camera picture went: the same connection, and the same lock on every frame. */
export async function shareScreen(): Promise<void> {
  const mine = run;
  if (!mine || now?.screen) return;
  try {
    const stream = await openScreen(false);
    if (!stream) return;
    if (run !== mine || now?.screen) return stream.getTracks().forEach((t) => t.stop());
    faceBefore = now?.cam ?? false;
    show({ screen: true, cam: false, notice: now?.mic ? null : (now?.notice ?? null) });
    await swap('video', stream.getVideoTracks()[0]);
    tell();
  } catch (err) {
    if (run === mine) show({ notice: err instanceof Error ? err.message : String(err) });
  }
}
export async function stopScreen(): Promise<void> {
  if (now?.screen) await setCamera(faceBefore);
}
