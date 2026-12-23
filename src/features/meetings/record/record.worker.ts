/// <reference lib="webworker" />
/**
 * Turns the pictures and the sound of a meeting into an MP4, straight onto the disk of this device. Nothing of it stays
 * in memory, so two hours are no harder than two minutes. While it runs the file is in pieces that play even if the page
 * dies; at the end it becomes an ordinary MP4 without being encoded again.
 */
import { ALL_FORMATS, AudioSample, AudioSampleSource, BlobSource, canEncodeAudio, Conversion, getFirstEncodableVideoCodec, Input, Mp4OutputFormat, Output, StreamTarget, VideoSample, VideoSampleSource, type StreamTargetChunk } from 'mediabunny';
import { FOLDER, type FromWorker, type ToWorker } from './record.types';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const say = (message: FromWorker) => scope.postMessage(message);
const PART = '.part.mp4';
/** How far the sound may be from the clock before it is brought back. */
const DRIFT_S = 0.25;

const folderOf = async (folder: string) => (await (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create: true })).getDirectoryHandle(folder, { create: true });

async function fileTarget(dir: FileSystemDirectoryHandle, name: string, onSize?: (bytes: number) => void) {
  const access = await (await dir.getFileHandle(name, { create: true })).createSyncAccessHandle();
  access.truncate(0);
  let size = 0;
  const writable = new WritableStream<StreamTargetChunk>({
    write: ({ data, position }) => {
      if (access.write(data, { at: position }) !== data.byteLength) throw new DOMException('No space left', 'QuotaExceededError');
      size = Math.max(size, position + data.byteLength);
      onSize?.(size);
    },
  });
  return { target: new StreamTarget(writable), close: () => (access.flush(), access.close()) };
}

/** From pieces to an ordinary file, which every player can wind. Copies, does not encode. */
async function finish(dir: FileSystemDirectoryHandle, part: string): Promise<string | null> {
  const name = part.replace(PART, '.mp4');
  const file = await (await dir.getFileHandle(part)).getFile();
  if (file.size < 1_000) {
    await dir.removeEntry(part);
    return null;
  }
  const to = await fileTarget(dir, name);
  try {
    const conversion = await Conversion.init({ input: new Input({ source: new BlobSource(file), formats: ALL_FORMATS }), output: new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: to.target }) });
    if (!conversion.isValid) throw new Error('This recording cannot be rewritten');
    await conversion.execute();
    to.close();
    await dir.removeEntry(part);
    return name;
  } catch (err) {
    // No room for a second copy, most likely. The pieces are a film too.
    console.warn('Recording kept in pieces:', err);
    to.close();
    await dir.removeEntry(name).catch(() => undefined);
    return part;
  }
}

interface Running {
  dir: FileSystemDirectoryHandle;
  part: string;
  output: Output;
  video: VideoSampleSource;
  sound: AudioSampleSource | null;
  rate: number;
  close: () => void;
  timer: number;
  waiting: number;
  soundWaiting: number;
  lastFrame: number;
  /** Where the sound has come to, in samples. */
  heard: number;
  over: boolean;
}
let running: Running | null = null;

async function start(o: Extract<ToWorker, { start: unknown }>['start']): Promise<void> {
  const size = { width: o.width, height: o.height, bitrate: o.bitrate };
  const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], size);
  if (!codec) throw new Error('This browser cannot make a video. Use Chrome, Edge or Safari, up to date.');
  if (!(await canEncodeAudio('aac', { numberOfChannels: 1, sampleRate: o.rate, bitrate: 96_000 }))) (await import('@mediabunny/aac-encoder')).registerAacEncoder();
  const dir = await folderOf(o.folder);
  const part = `${o.name}${PART}`;
  let told = 0;
  const to = await fileTarget(dir, part, (bytes) => {
    if (bytes - told < 1_000_000) return;
    told = bytes;
    say({ bytes });
  });
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 2 }), target: to.target });
  const video = new VideoSampleSource({ codec, bitrate: o.bitrate, keyFrameInterval: 4, latencyMode: 'realtime' });
  const sound = new AudioSampleSource({ codec: 'aac', bitrate: 96_000 });
  output.addVideoTrack(video, { frameRate: o.fps });
  output.addAudioTrack(sound);
  await output.start();
  const mine: Running = { dir, part, output, video, sound, rate: o.rate, close: to.close, timer: 0, waiting: 0, soundWaiting: 0, lastFrame: -1, heard: 0, over: false };
  running = mine;
  // The clock is here: a page in the background is slowed down, a worker is not. A device that is behind gets fewer pictures.
  mine.timer = scope.setInterval(() => mine.waiting < 3 && mine.soundWaiting < 40 && say({ tick: true }), 1_000 / o.fps);
  say({ ready: true });
}

function fail(mine: Running, err: unknown): void {
  if (mine.over) return;
  console.warn('Recording:', err);
  const full = (err as { name?: string })?.name === 'QuotaExceededError';
  void stop(full ? 'The storage of this device is full. The recording ends here.' : 'The recording stopped by itself. What was recorded is kept.');
}

function addFrame(frame: VideoFrame): void {
  const mine = running;
  const at = frame.timestamp / 1e6;
  if (!mine || mine.over || at <= mine.lastFrame) return frame.close();
  mine.lastFrame = at;
  mine.waiting += 1;
  const sample = new VideoSample(frame);
  void mine.video.add(sample).catch((err: unknown) => fail(mine, err)).finally(() => {
    sample.close();
    mine.waiting -= 1;
  });
}

function addSound(piece: Float32Array<ArrayBuffer>, at: number): void {
  const mine = running;
  if (!mine?.sound || mine.over) return;
  const add = (data: Float32Array<ArrayBuffer>) => {
    const sample = new AudioSample({ data, format: 'f32', numberOfChannels: 1, sampleRate: mine.rate, timestamp: mine.heard / mine.rate });
    mine.heard += data.length;
    mine.soundWaiting += 1;
    void mine.sound?.add(sample).catch((err: unknown) => fail(mine, err)).finally(() => {
      sample.close();
      mine.soundWaiting -= 1;
    });
  };
  // `at` is when the piece ended. A sound that was stopped by a telephone call comes back at its place.
  const missing = at - (mine.heard + piece.length) / mine.rate;
  if (missing < -DRIFT_S) return;
  for (let gap = missing > DRIFT_S ? Math.round(missing * mine.rate) : 0; gap > 0; gap -= mine.rate) add(new Float32Array(Math.min(gap, mine.rate)));
  add(piece);
}

async function stop(problem?: string): Promise<void> {
  const mine = running;
  if (!mine || mine.over) return;
  mine.over = true;
  running = null;
  scope.clearInterval(mine.timer);
  if (problem) say({ failed: problem });
  await mine.output.finalize().catch((err: unknown) => console.warn('Recording end:', err));
  mine.close();
  say({ done: await finish(mine.dir, mine.part) });
}

/** What a page that closed or crashed left behind. */
async function recover(folder: string): Promise<void> {
  const dir = await folderOf(folder);
  const parts: string[] = [];
  for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) if (name.endsWith(PART)) parts.push(name);
  const out: string[] = [];
  for (const part of parts) {
    const name = await finish(dir, part).catch(() => null);
    if (name) out.push(name);
  }
  say({ recovered: out });
}

scope.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if ('frame' in data) return addFrame(data.frame);
  if ('sound' in data) return addSound(data.sound, data.at);
  if ('stop' in data) return void stop();
  if ('recover' in data) return void recover(data.recover.folder).catch(() => say({ recovered: [] }));
  void start(data.start).catch((err: unknown) => say({ failed: err instanceof Error ? err.message : String(err) }));
};
