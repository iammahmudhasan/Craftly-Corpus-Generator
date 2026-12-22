/**
 * Locks every sound and picture frame of a call before it reaches the network (docs/decisions/0038), with
 * AES-256-GCM and a key the sender made for this call. A frame becomes: a few bytes a relay may see, then the locked
 * rest, then its nonce. Runs in a worker.
 */
const IV = 12;
/** VP8 needs its header readable to cut a frame into packets; it says only "key frame" and the size. */
const OPEN = { key: 10, delta: 3, audio: 1 };

export interface Frame {
  data: ArrayBuffer;
  type?: string;
}
type Transform = (frame: Frame) => Promise<boolean>;

export const frameKey = (raw: BufferSource) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
const openBytes = (frame: Frame) => (frame.type === 'key' ? OPEN.key : frame.type === 'delta' ? OPEN.delta : OPEN.audio);

/** Without a key nothing is sent. The nonce never repeats: random for the stream, then a counter. */
export function frameLocker(getKey: () => CryptoKey | undefined): Transform {
  const stream = crypto.getRandomValues(new Uint8Array(8));
  let count = 0;
  return async (frame) => {
    const key = getKey();
    if (!key || count === 0xffffffff) return false;
    const iv = new Uint8Array(IV);
    iv.set(stream);
    new DataView(iv.buffer).setUint32(8, count++);
    const plain = new Uint8Array(frame.data);
    const head = plain.slice(0, Math.min(openBytes(frame), plain.length));
    const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: head }, key, plain.slice(head.length)));
    const out = new Uint8Array(head.length + locked.length + IV);
    out.set(head);
    out.set(locked, head.length);
    out.set(iv, head.length + locked.length);
    frame.data = out.buffer;
    return true;
  };
}

/** What does not open is dropped: it was not locked by the person it should come from. */
export function frameOpener(getKey: () => CryptoKey | undefined): Transform {
  return async (frame) => {
    const key = getKey();
    const all = new Uint8Array(frame.data);
    const head = all.slice(0, openBytes(frame));
    if (!key || all.length < head.length + IV + 16) return false;
    try {
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(all.length - IV), additionalData: head }, key, all.slice(head.length, all.length - IV)));
      const out = new Uint8Array(head.length + plain.length);
      out.set(head);
      out.set(plain, head.length);
      frame.data = out.buffer;
      return true;
    } catch {
      return false;
    }
  };
}
