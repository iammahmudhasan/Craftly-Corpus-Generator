/** Lets the worker lock what leaves and open what arrives, in the way this browser offers. */
interface OldSender {
  createEncodedStreams(): { readable: ReadableStream; writable: WritableStream };
}
type ScriptTransform = new (worker: Worker, options: { side: string }) => unknown;
const scriptTransform = () => (globalThis as { RTCRtpScriptTransform?: ScriptTransform }).RTCRtpScriptTransform;
const oldStreams = () => typeof RTCRtpSender !== 'undefined' && 'createEncodedStreams' in RTCRtpSender.prototype;

/** A browser that cannot lock the sound and picture itself makes no calls. */
export const canCall = () => typeof RTCPeerConnection !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && (Boolean(scriptTransform()) || oldStreams());

/** Everything this end sends or receives goes through the worker from now on. */
export function attach(end: RTCRtpSender | RTCRtpReceiver, worker: Worker, side: string): void {
  const Transform = scriptTransform();
  if (Transform) {
    (end as unknown as { transform: unknown }).transform = new Transform(worker, { side });
    return;
  }
  const { readable, writable } = (end as unknown as OldSender).createEncodedStreams();
  worker.postMessage({ streams: { readable, writable, side } }, [readable, writable] as unknown as Transferable[]);
}

/** For every connection whose frames are locked. */
export const connectionOptions = (): RTCConfiguration => (scriptTransform() ? {} : ({ encodedInsertableStreams: true } as RTCConfiguration));

/** Only VP8: every browser has it, and its frames can be locked. */
export function onlyVp8(video: RTCRtpTransceiver): void {
  const all = RTCRtpReceiver.getCapabilities?.('video')?.codecs ?? [];
  const some = all.filter((c) => /\/(vp8|rtx|red|ulpfec)$/i.test(c.mimeType));
  if (some.length) video.setCodecPreferences?.(some);
}
