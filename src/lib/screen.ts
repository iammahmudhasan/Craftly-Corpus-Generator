/** Every computer browser can; iPhones from iOS 27; no browser on Android offers it to a website. */
export const canShareScreen = () => typeof navigator.mediaDevices?.getDisplayMedia === 'function';

/** Asks which screen, window or tab to show. Null when the person closed the question. Call it straight from a tap. */
export async function openScreen(sound: boolean): Promise<MediaStream | null> {
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 }, width: { max: 1920 }, height: { max: 1080 } }, audio: sound });
    // Letters stay sharp; the picture rather comes a little less often.
    stream.getVideoTracks()[0].contentHint = 'detail';
    return stream;
  } catch (err) {
    const { name, message } = err instanceof Error ? err : { name: '', message: '' };
    if (name === 'NotAllowedError' && /system/i.test(message)) throw new Error('Your computer does not let this browser show the screen. Allow it in the system settings under Screen Recording.');
    if (name === 'NotAllowedError' || name === 'AbortError') return null;
    throw new Error('The screen could not be shown. Try again.');
  }
}

/** Fills the display with a shared screen. A wide one turns the phone's picture on its side, where the phone allows it. */
export async function toggleFullScreen(box: HTMLElement | null): Promise<void> {
  if (document.fullscreenElement) return document.exitFullscreen();
  const video = box?.querySelector('video');
  await box?.requestFullscreen();
  const turn = screen.orientation as ScreenOrientation & { lock?: (to: string) => Promise<void> };
  if (video && video.videoWidth > video.videoHeight) await turn.lock?.('landscape').catch(() => undefined);
}
