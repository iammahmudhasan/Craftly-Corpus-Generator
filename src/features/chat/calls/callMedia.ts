import { lockNote } from '../crypto/keyring';
import { DEVICE, sendNote } from './calls.service';
import { now, run, show } from './callStore';
import type { Signal } from './calls.types';
import { mediaProblem, openCamera, openMicrophone } from './media';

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

/** Tells everybody in the call. */
export const tell = (signal: Signal) => run?.peers.forEach((_, device) => void send(device, signal));
export const about = () => ({ mic: Boolean(now?.mic && now.local.getAudioTracks().length), cam: now?.cam ?? false });

/** Opens the microphone into a call that may already go on. Until then the others are heard. */
export async function addMicrophone(): Promise<void> {
  const mine = run;
  const asking = window.setTimeout(() => run === mine && show({ notice: 'Allow the microphone, so the others can hear you.' }), 700);
  try {
    const track = (await openMicrophone()).getAudioTracks()[0];
    if (run !== mine) return track.stop();
    show({ mic: true, notice: null });
    await swap('audio', track);
  } catch (err) {
    if (run === mine) show({ mic: false, notice: mediaProblem(err, 'microphone') });
  } finally {
    window.clearTimeout(asking);
  }
  if (run === mine) tell({ t: 'state', ...about() });
}

export function setMicrophone(on: boolean): void {
  if (on && now && !now.local.getAudioTracks().length) return void addMicrophone();
  now?.local.getAudioTracks().forEach((t) => (t.enabled = on));
  show({ mic: on });
  tell({ t: 'state', ...about() });
}

export async function setCamera(on: boolean, back = now?.back ?? false): Promise<void> {
  try {
    // Many phones open one camera at a time.
    now?.local.getVideoTracks().forEach((t) => t.stop());
    const track = on ? (await openCamera(back)).getVideoTracks()[0] : null;
    show({ cam: on, back, notice: now?.mic ? null : (now?.notice ?? null) });
    await swap('video', track);
  } catch (err) {
    show({ cam: false, notice: mediaProblem(err, 'camera') });
    await swap('video', null);
  }
  tell({ t: 'state', ...about() });
}
