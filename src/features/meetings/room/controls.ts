import { mediaProblem, openFor } from '../../chat';
import { asHost, sendNote, setSelf } from '../meetings.service';
import type { HostAction } from '../meetings.types';
import { cameraTrack, chosen } from './devices';
import { lockNote } from './meetKey';
import { room, show } from './roomStore';
import { live, popEmoji, self, send, stopSending, wantMedia } from './session';

const complain = (err: unknown) => show({ notice: err instanceof Error ? err.message : String(err) });
const tell = (change: Parameters<typeof setSelf>[1]): void => {
  if (live) void setSelf(live.id, change).catch(complain);
};

export async function setMic(on: boolean): Promise<void> {
  const mine = live;
  if (!mine) return;
  try {
    if (on && (!mine.mic || mine.mic.readyState === 'ended')) await changeMic();
    if (live !== mine) return;
    if (mine.mic) mine.mic.enabled = on;
    show({ mic: on, notice: null });
    tell({ mic: on });
  } catch (err) {
    show({ mic: false, notice: mediaProblem(err, 'microphone') });
  }
}

/** Opens the chosen microphone and puts it in the place of the one before. */
export async function changeMic(): Promise<void> {
  const mine = live;
  if (!mine) return;
  mine.mic?.stop();
  const { track } = await openFor('speaker', chosen('audioinput'));
  if (live !== mine) return track.stop();
  track.enabled = room?.mic ?? false;
  mine.mic = track;
  const sender = mine.senders.get('mic');
  if (sender) await sender.replace(track);
  else await send('mic', () => (mine.mic ? [mine.mic] : []));
}

export async function setCam(on: boolean, back = room?.back ?? false): Promise<void> {
  const mine = live;
  if (!mine || !room) return;
  room.localCam?.getTracks().forEach((t) => t.stop());
  if (!on) {
    show({ cam: false, localCam: null });
    stopSending('cam');
    return tell({ stop: 'cam' });
  }
  try {
    const track = await cameraTrack(back);
    if (live !== mine) return track.stop();
    track.onended = () => {
      if (room?.localCam?.getTracks().includes(track)) void setCam(false);
    };
    show({ cam: true, back, localCam: new MediaStream([track]), notice: null });
    const sender = mine.senders.get('cam');
    if (sender) await sender.replace(track);
    else await send('cam', () => room?.localCam?.getVideoTracks() ?? []);
  } catch (err) {
    show({ cam: false, localCam: null, notice: mediaProblem(err, 'camera') });
    stopSending('cam');
    tell({ stop: 'cam' });
  }
}

/** Phones have no way to show their screen from a website. */
export const canShareScreen = () => Boolean(navigator.mediaDevices?.getDisplayMedia) && !/Android|iPhone|iPad/i.test(navigator.userAgent);

export async function shareScreen(): Promise<void> {
  const mine = live;
  if (!mine || room?.screen) return;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 }, width: { max: 1920 }, height: { max: 1080 } }, audio: true });
  } catch (err) {
    // Closing the picker is an answer, not a problem.
    if (!(err instanceof DOMException && err.name === 'NotAllowedError')) complain(err);
    return;
  }
  if (live !== mine) return stream.getTracks().forEach((t) => t.stop());
  const [video] = stream.getVideoTracks();
  video.contentHint = 'detail';
  video.onended = () => stopScreen();
  show({ screen: true, localScreen: stream, notice: null });
  await send('screen', () => room?.localScreen?.getTracks() ?? []);
}
export function stopScreen(notice: string | null = null): void {
  if (!room?.screen) return;
  room.localScreen?.getTracks().forEach((t) => {
    t.onended = null;
    t.stop();
  });
  stopSending('screen');
  show({ screen: false, localScreen: null, notice });
  tell({ stop: 'screen' });
}

export const setHand = (up: boolean) => tell({ hand: up });

export async function say(text: string): Promise<void> {
  const mine = live;
  const me = self();
  if (!mine?.key || !me || !room) return;
  const id = crypto.randomUUID();
  mine.notes.add(id);
  show({ lines: [...room.lines, { id, from: me.user_id, text, at: new Date().toISOString() }] });
  try {
    await sendNote(mine.id, id, await lockNote(mine.id, mine.key, id, JSON.stringify(['text', text])), true);
  } catch {
    if (room) show({ lines: room.lines.map((l) => (l.id === id ? { ...l, failed: true } : l)) });
  }
}
export async function react(emoji: string): Promise<void> {
  const mine = live;
  const me = self();
  if (!mine?.key || !me) return;
  const id = crypto.randomUUID();
  mine.notes.add(id);
  popEmoji(id, me.user_id, emoji);
  await sendNote(mine.id, id, await lockNote(mine.id, mine.key, id, JSON.stringify(['emoji', emoji])), false).catch(() => undefined);
}

export const host = (action: HostAction, user?: string) => (live ? asHost(live.id, action, user).catch(complain) : Promise.resolve());

/** The tiles on the screen say which pictures they show, and how large. */
export function setSeen(seen: Map<string, 'a' | 'b' | 'c'>): void {
  if (!room) return;
  const same = seen.size === room.seen.size && [...seen].every(([d, s]) => room?.seen.get(d) === s);
  if (same) return;
  show({ seen });
  wantMedia();
}
