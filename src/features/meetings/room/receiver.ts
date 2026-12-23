import { attach, connectionOptions } from '../../../lib/frameStreams';
import type { Media } from '../meetings.service';
import type { Kind } from '../meetings.types';
import { gathered } from './sender';

export interface Want {
  device: string;
  kind: Kind;
  /** The number of their connection: another one means that it began anew. */
  v: number;
  /** a, b or c: large, middle, small. */
  rid: string;
}
interface Have extends Want {
  mid: string;
}
export const nameOf = (w: Pick<Want, 'device' | 'kind'>) => `${w.device} ${w.kind}`;

const LOST_MS = 5_000;
const RETRY_MS = 1_200;
/** Closed places stay in the description. After so many a new connection is cheaper. */
const MOST_PLACES = 220;

/** Takes what others send, all of it over one connection. Changes go one after the other. */
export class Receiver {
  private pc: RTCPeerConnection | null = null;
  private wants = new Map<string, Want>();
  private have = new Map<string, Have>();
  private readonly attached = new WeakSet<RTCRtpReceiver>();
  private generation = 0;
  private running = false;
  private again = false;
  private retry: number | undefined;
  private lost: number | undefined;
  private failures = 0;
  private closed = false;

  constructor(private readonly servers: () => Promise<RTCIceServer[]>, private readonly worker: Worker, private readonly media: Media, private readonly onTracks: (tracks: Map<string, MediaStreamTrack>) => void, private readonly onLink: (open: boolean) => void) {}

  want(list: Want[]): void {
    this.wants = new Map(list.map((w) => [nameOf(w), w]));
    void this.work();
  }

  private slot = (mid: string) => `${this.generation}:${mid}`;

  private publish(): void {
    const tracks = new Map<string, MediaStreamTrack>();
    const all = this.pc?.getTransceivers() ?? [];
    this.have.forEach((h, name) => {
      const track = all.find((t) => t.mid === h.mid)?.receiver.track;
      if (track) tracks.set(name, track);
    });
    this.onTracks(tracks);
  }

  private async work(): Promise<void> {
    if (this.running) return void (this.again = true);
    this.running = true;
    window.clearTimeout(this.retry);
    try {
      do {
        this.again = false;
        if (!this.closed) await this.step();
      } while (this.again && !this.closed);
      this.failures = 0;
    } catch (err) {
      console.warn('Meeting media:', err);
      // The state of the connection is not known any more: begin a new one.
      this.reset();
      this.failures++;
      this.retry = window.setTimeout(() => void this.work(), Math.min(15_000, RETRY_MS * 2 ** Math.min(4, this.failures)));
    } finally {
      this.running = false;
    }
  }

  private reset(): void {
    this.generation++;
    window.clearTimeout(this.lost);
    if (this.pc) {
      this.pc.onconnectionstatechange = null;
      this.pc.close();
    }
    this.pc = null;
    this.have.clear();
    if (!this.closed) this.publish();
  }

  private async connect(): Promise<RTCPeerConnection> {
    const servers = await this.servers();
    await this.media.receive();
    const pc = new RTCPeerConnection({ iceServers: servers, bundlePolicy: 'max-bundle', ...connectionOptions() });
    pc.onconnectionstatechange = () => {
      window.clearTimeout(this.lost);
      const state = pc.connectionState;
      if (state === 'connected') return this.onLink(true);
      if (state !== 'failed' && state !== 'disconnected') return;
      this.onLink(false);
      this.lost = window.setTimeout(() => {
        if (this.closed || pc !== this.pc) return;
        this.reset();
        void this.work();
      }, state === 'failed' ? 0 : LOST_MS);
    };
    if (this.closed) pc.close();
    this.pc = pc;
    return pc;
  }

  private async step(): Promise<void> {
    if ((this.pc?.getTransceivers().length ?? 0) > MOST_PLACES) this.reset();
    const gone = [...this.have].filter(([name, h]) => this.wants.get(name)?.v !== h.v);
    if (gone.length) {
      for (const [name, h] of gone) {
        this.have.delete(name);
        this.worker.postMessage({ slot: this.slot(h.mid), from: null });
      }
      this.publish();
      await this.media.drop(gone.map(([, h]) => h.mid));
    }
    const fresh = [...this.wants.values()].filter((w) => !this.have.has(nameOf(w)));
    if (fresh.length) await this.take(fresh.slice(0, 48));
    if (fresh.length > 48) this.again = true;
    const resized = [...this.have.values()].filter((h) => h.kind === 'cam' && this.wants.get(nameOf(h)) && this.wants.get(nameOf(h))?.rid !== h.rid);
    if (resized.length) {
      for (const h of resized) h.rid = this.wants.get(nameOf(h))?.rid ?? h.rid;
      await this.media.layers(resized.map((h) => ({ mid: h.mid, rid: h.rid })));
    }
  }

  private async take(fresh: Want[]): Promise<void> {
    const pc = this.pc ?? (await this.connect());
    if (this.closed) return;
    const answer = await this.media.pull(fresh.map(({ device, kind, rid }) => ({ device, kind, rid })));
    if (this.closed || pc !== this.pc) return;
    const got = answer.tracks.filter((t): t is typeof t & { mid: string } => t.mid !== null);
    // Whose it is, before the first frame can come.
    for (const t of got) this.worker.postMessage({ slot: this.slot(t.mid), from: nameOf(t) });
    if (answer.offer) {
      await pc.setRemoteDescription({ type: 'offer', sdp: answer.offer });
      for (const tr of pc.getTransceivers()) {
        if (!tr.mid || this.attached.has(tr.receiver)) continue;
        this.attached.add(tr.receiver);
        attach(tr.receiver, this.worker, this.slot(tr.mid));
      }
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      await this.media.answer(pc.localDescription?.sdp ?? '');
    }
    for (const t of got) {
      const w = fresh.find((f) => f.device === t.device && f.kind === t.kind);
      if (w) this.have.set(nameOf(w), { ...w, mid: t.mid });
    }
    this.publish();
    // Somebody whose connection is not up yet: a moment later again.
    if (got.length < fresh.length) this.retry = window.setTimeout(() => void this.work(), RETRY_MS);
  }

  /** How loud each voice is, 0 to 1. */
  levels(): Map<string, number> {
    const out = new Map<string, number>();
    const all = this.pc?.getTransceivers() ?? [];
    for (const h of this.have.values()) {
      if (h.kind !== 'mic') continue;
      const [source] = all.find((t) => t.mid === h.mid)?.receiver.getSynchronizationSources() ?? [];
      // A source that sent nothing lately keeps its last level.
      if (source && performance.timeOrigin + performance.now() - source.timestamp < 500) out.set(h.device, source.audioLevel ?? 0);
    }
    return out;
  }

  close(): void {
    this.closed = true;
    window.clearTimeout(this.retry);
    this.reset();
  }
}
