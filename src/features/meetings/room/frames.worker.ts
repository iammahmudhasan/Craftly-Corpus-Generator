import { frameKey, frameLocker, frameOpener, type Frame } from '../../../lib/frames';

/**
 * Locks and opens the frames of a meeting (docs/decisions/0041). All pages have the same key of the moment; from it
 * comes one key for each sender and each thing they send, so nothing can be shown as somebody else's or as something
 * else. The last byte of a frame says which key of the moment it was.
 */
type Streams = { readable: ReadableStream<Frame>; writable: WritableStream<Frame> };
type Message =
  | { key: { index: number; raw: ArrayBuffer } }
  | { use: number }
  /** What a connection carries: "<device> <kind>". */
  | { slot: string; from: string | null }
  | { streams: Streams & { side: string } };

/** Frames on their way still come with the key before. */
const KEEP = 3;
const keys = new Map<number, CryptoKey>();
const slots = new Map<string, string>();
const made = new Map<string, Promise<CryptoKey>>();
let current: number | null = null;

function keyFor(index: number, from: string): Promise<CryptoKey> | null {
  const base = keys.get(index);
  if (!base) return null;
  const name = `${index} ${from}`;
  let key = made.get(name);
  if (!key) {
    const info = new TextEncoder().encode(JSON.stringify(['craftly-meet/1', 'frames', from]));
    key = crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info }, base, 256).then(frameKey);
    made.set(name, key);
  }
  return key;
}

/** The side of a connection that sends is named "send <device> <kind>". */
function run({ readable, writable }: Streams, side: string): void {
  let key: CryptoKey | undefined;
  const lock = frameLocker(() => key);
  const open = frameOpener(() => key);
  const own = side.startsWith('send ') ? side.slice(5) : null;
  const locks = async (frame: Frame) => {
    const index = current;
    if (index === null || own === null) return false;
    key = (await keyFor(index, own)) ?? undefined;
    if (!(await lock(frame))) return false;
    const out = new Uint8Array(frame.data.byteLength + 1);
    out.set(new Uint8Array(frame.data));
    out[out.length - 1] = index;
    frame.data = out.buffer;
    return true;
  };
  const opens = async (frame: Frame) => {
    const from = slots.get(side);
    const all = new Uint8Array(frame.data);
    if (!from || all.length < 2) return false;
    key = (await keyFor(all[all.length - 1], from)) ?? undefined;
    frame.data = frame.data.slice(0, all.length - 1);
    return open(frame);
  };
  readable
    .pipeThrough(new TransformStream<Frame, Frame>({
      async transform(frame, out) {
        if (await (own === null ? opens(frame) : locks(frame))) out.enqueue(frame);
      },
    }))
    .pipeTo(writable)
    .catch(() => undefined);
}

self.onmessage = async ({ data }: MessageEvent<Message>) => {
  if ('key' in data) {
    const { index, raw } = data.key;
    const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits']);
    keys.delete(index);
    for (const name of made.keys()) if (name.startsWith(`${index} `)) made.delete(name);
    keys.set(index, base);
    for (const old of [...keys.keys()].slice(0, -KEEP)) {
      if (old === current) continue;
      keys.delete(old);
      for (const name of made.keys()) if (name.startsWith(`${old} `)) made.delete(name);
    }
  } else if ('use' in data) current = data.use;
  else if ('slot' in data) {
    if (data.from) slots.set(data.slot, data.from);
    else slots.delete(data.slot);
  } else run(data.streams, data.streams.side);
};
(self as unknown as { onrtctransform: (e: { transformer: Streams & { options: { side: string } } }) => void }).onrtctransform = ({ transformer }) => run(transformer, transformer.options.side);
