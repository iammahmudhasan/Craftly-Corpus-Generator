import type { Route } from './calls.types';
import { openMicrophone } from './media';

/**
 * Where a call is heard. Chrome on Android has no list of loudspeakers: it plays a call through whatever belongs to
 * the chosen microphone, and takes the loudspeaker when a page names none. These are its fixed names
 * (CommunicationDeviceSelector.java in Chromium). Other browsers do not have them, and there the phone decides.
 */
const SPEAKER = 'Speakerphone';
const EARPIECE = 'Headset earpiece';
const QUIET = ['Wired headset', 'USB audio', 'Bluetooth headset', EARPIECE];

export interface Heard {
  /** Null when this browser gives no choice. */
  route: Route | null;
  /** Held to the ear, not a headset. */
  ear: boolean;
}

/** Names are readable only once the microphone is allowed. */
async function deviceFor(route: Route): Promise<{ id: string; ear: boolean } | null> {
  const all = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'audioinput' && d.deviceId);
  const speaker = all.find((d) => d.label === SPEAKER);
  const quiet = QUIET.map((name) => all.find((d) => d.label === name)).find(Boolean);
  // A tablet has no earpiece: nothing to choose.
  if (!speaker || !quiet) return null;
  return route === 'speaker' ? { id: speaker.deviceId, ear: false } : { id: quiet.deviceId, ear: quiet.label === EARPIECE };
}

/** Opens the microphone so that the call is heard in the wanted place. */
export async function openFor(route: Route, wished?: string): Promise<Heard & { track: MediaStreamTrack }> {
  const open = async (id?: string) => (await openMicrophone(id)).getAudioTracks()[0];
  let device = await deviceFor(route);
  if (!device) {
    // A computer: the microphone its owner chose, if it is still there.
    const track = await open(wished).catch((err: unknown) => (wished ? open() : Promise.reject(err)));
    device = await deviceFor(route);
    if (!device) return { track, route: null, ear: false };
    track.stop();
  }
  try {
    return { track: await open(device.id), route, ear: device.ear };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotAllowedError') throw err;
    return { track: await open(), route: null, ear: false };
  }
}

/** True when a headset came or went, so another microphone belongs to this route now. */
export async function moved(route: Route, track?: MediaStreamTrack): Promise<boolean> {
  const device = await deviceFor(route);
  return Boolean(device && track && track.getSettings().deviceId !== device.id);
}

/** On Android sound that begins before the microphone is open stays on the loudspeaker for the whole call. */
export const soundWaits = () => /Android/i.test(navigator.userAgent);
