import { useCallback, useEffect, useState } from 'react';

/** Which microphone, camera and loudspeaker somebody chose, remembered on this device. */
const KEY = 'craftly-meet-devices';
type Choice = Partial<Record<MediaDeviceKind, string>>;

function load(): Choice {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Choice;
  } catch {
    return {};
  }
}
let choice = load();
export const chosen = (kind: MediaDeviceKind) => choice[kind];
export function choose(kind: MediaDeviceKind, id: string): void {
  choice = { ...choice, [kind]: id };
  try {
    localStorage.setItem(KEY, JSON.stringify(choice));
  } catch {
    // Only for this visit then.
  }
}

const phone = () => /Android|iPhone|iPad/i.test(navigator.userAgent);

export async function cameraTrack(back: boolean): Promise<MediaStreamTrack> {
  // Three sizes are made at once, which a phone does well only from a smaller picture.
  const size = phone() ? { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24, max: 30 } } : { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } };
  const id = chosen('videoinput');
  const which: MediaTrackConstraints = !phone() && id ? { deviceId: { ideal: id } } : { facingMode: back ? 'environment' : 'user' };
  return (await navigator.mediaDevices.getUserMedia({ video: { ...size, ...which } })).getVideoTracks()[0];
}

/** Names of the devices are known once one of them is allowed. */
export function useDevices(): { list: MediaDeviceInfo[]; look: () => void } {
  const [list, setList] = useState<MediaDeviceInfo[]>([]);
  const look = useCallback(() => void navigator.mediaDevices?.enumerateDevices().then((all) => setList(all.filter((d) => d.deviceId && d.label))).catch(() => undefined), []);
  useEffect(() => {
    look();
    navigator.mediaDevices?.addEventListener('devicechange', look);
    return () => navigator.mediaDevices?.removeEventListener('devicechange', look);
  }, [look]);
  return { list, look };
}
