import { frameKey, frameLocker, frameOpener, type Frame } from '../../../lib/frames';

/** `side` is "send", or the device whose sound and picture arrive. */
interface Options {
  side: string;
}
type Streams = { readable: ReadableStream<Frame>; writable: WritableStream<Frame> };
type Message = { key: { side: string; raw: ArrayBuffer } } | { streams: Streams & Options };

const keys = new Map<string, CryptoKey>();

function run({ readable, writable }: Streams, { side }: Options): void {
  const change = (side === 'send' ? frameLocker : frameOpener)(() => keys.get(side));
  readable
    .pipeThrough(new TransformStream<Frame, Frame>({
      async transform(frame, out) {
        if (await change(frame)) out.enqueue(frame);
      },
    }))
    .pipeTo(writable)
    .catch(() => undefined);
}

self.onmessage = async ({ data }: MessageEvent<Message>) => {
  if ('key' in data) keys.set(data.key.side, await frameKey(data.key.raw));
  else run(data.streams, data.streams);
};
(self as unknown as { onrtctransform: (e: { transformer: Streams & { options: Options } }) => void }).onrtctransform = ({ transformer }) => run(transformer, transformer.options);
