import { attach, connectionOptions, onlyVp8 } from '../../../lib/frameStreams';
import type { Showing, Signal } from './calls.types';

const LOST_MS = 4_000;
const GATHER_MS = 80;

export interface PeerOptions {
  device: string;
  /** Exactly one of the two offers: who came later. */
  offers: boolean;
  servers: RTCIceServer[];
  worker: Worker;
  tracks: () => { audio: MediaStreamTrack | null; video: MediaStreamTrack | null };
  about: () => Showing & { key: string };
  send: (signal: Signal) => Promise<void>;
  onTheirs: (about: Showing & { key?: string }) => void;
  onLink: (link: 'connecting' | 'open' | 'lost') => void;
  /** Addresses to try again with. */
  fresh: () => Promise<RTCIceServer[]>;
}

/** The connection to one other person in the call. */
export class Peer {
  readonly stream = new MediaStream();
  private readonly pc: RTCPeerConnection;
  private audio: RTCRtpTransceiver | null = null;
  private video: RTCRtpTransceiver | null = null;
  private early: RTCIceCandidateInit[] = [];
  private found: RTCIceCandidateInit[] = [];
  private gather: number | undefined;
  private lost: number | undefined;
  private turn: Promise<unknown> = Promise.resolve();
  private closed = false;
  private readonly opened = new Set<RTCRtpReceiver>();

  constructor(private readonly o: PeerOptions) {
    this.pc = new RTCPeerConnection({ iceServers: o.servers, bundlePolicy: 'max-bundle', ...connectionOptions() });
    this.pc.ontrack = ({ track, receiver }) => {
      this.open(receiver);
      this.stream.addTrack(track);
    };
    this.pc.onicecandidate = ({ candidate }) => {
      if (!candidate) return;
      this.found.push(candidate.toJSON());
      this.gather ??= window.setTimeout(() => {
        this.gather = undefined;
        void this.send({ t: 'ice', list: this.found.splice(0) });
      }, GATHER_MS);
    };
    this.pc.onconnectionstatechange = () => this.onState();
    if (o.offers) void this.queue(() => this.offer(false));
  }

  /** Steps of the handshake never overlap. */
  private queue(step: () => Promise<void>): Promise<unknown> {
    this.turn = this.turn.then(() => (this.closed ? undefined : step())).catch((err: unknown) => {
      if (!this.closed) console.warn('Call connection:', err);
    });
    return this.turn;
  }
  private async send(signal: Signal): Promise<void> {
    if (!this.closed) await this.o.send(signal).catch((err: unknown) => console.warn('Call note not sent:', err));
  }

  private onState(): void {
    window.clearTimeout(this.lost);
    const state = this.pc.connectionState;
    if (state === 'connected') return this.o.onLink('open');
    if (state !== 'disconnected' && state !== 'failed') return;
    this.o.onLink('lost');
    const again = () => {
      if (this.closed || this.pc.connectionState === 'connected') return;
      if (this.o.offers) void this.queue(() => this.offer(true));
      else void this.send({ t: 'again' });
      this.lost = window.setTimeout(again, 3 * LOST_MS);
    };
    // A short gap, as between two masts, closes by itself.
    this.lost = window.setTimeout(again, state === 'failed' ? 0 : LOST_MS);
  }

  /** Each receiver gets its key man once, before the first frame can come. */
  private open(receiver: RTCRtpReceiver): void {
    if (this.opened.has(receiver)) return;
    this.opened.add(receiver);
    attach(receiver, this.o.worker, this.o.device);
  }

  private take(audio: RTCRtpTransceiver, video: RTCRtpTransceiver): void {
    this.audio = audio;
    this.video = video;
    attach(audio.sender, this.o.worker, 'send');
    attach(video.sender, this.o.worker, 'send');
    this.open(audio.receiver);
    this.open(video.receiver);
    onlyVp8(video);
  }

  private async renew(): Promise<void> {
    this.pc.setConfiguration({ ...this.pc.getConfiguration(), iceServers: await this.o.fresh() });
  }

  /** Whether the packets go straight to the other side or over the relay. */
  async path(): Promise<'direct' | 'relay'> {
    const all = await this.pc.getStats();
    let relay = false;
    all.forEach((s: { type: string; selectedCandidatePairId?: string }) => {
      const pair = s.type === 'transport' && s.selectedCandidatePairId ? (all.get(s.selectedCandidatePairId) as { localCandidateId: string; remoteCandidateId: string } | undefined) : undefined;
      if (pair && [pair.localCandidateId, pair.remoteCandidateId].some((id) => (all.get(id) as { candidateType?: string } | undefined)?.candidateType === 'relay')) relay = true;
    });
    return relay ? 'relay' : 'direct';
  }

  private async offer(restart: boolean): Promise<void> {
    if (!this.audio) {
      const { audio, video } = this.o.tracks();
      this.take(this.pc.addTransceiver(audio ?? 'audio', { direction: 'sendrecv' }), this.pc.addTransceiver('video', { direction: 'sendrecv' }));
      await this.video?.sender.replaceTrack(video);
    }
    if (restart) await this.renew();
    if (restart && this.pc.signalingState === 'have-local-offer') await this.pc.setLocalDescription({ type: 'rollback' });
    await this.pc.setLocalDescription(await this.pc.createOffer({ iceRestart: restart }));
    await this.send({ t: 'offer', sdp: this.pc.localDescription?.sdp ?? '', ...this.o.about() });
  }

  handle(signal: Signal): Promise<unknown> {
    return this.queue(async () => {
      if (signal.t === 'state') return this.o.onTheirs(signal);
      if (signal.t === 'again') return this.o.offers ? this.offer(true) : undefined;
      if (signal.t === 'ice') {
        if (!this.pc.remoteDescription) return void this.early.push(...signal.list);
        for (const c of signal.list) await this.pc.addIceCandidate(c).catch(() => undefined);
        return;
      }
      if (signal.t === 'answer' && this.pc.signalingState !== 'have-local-offer') return;
      if (signal.t === 'offer' && this.pc.remoteDescription) await this.renew();
      // Their key first: the first frame can follow at once.
      this.o.onTheirs(signal);
      await this.pc.setRemoteDescription({ type: signal.t, sdp: signal.sdp });
      if (signal.t === 'offer') {
        if (!this.audio) {
          const [audio, video] = this.pc.getTransceivers();
          audio.direction = 'sendrecv';
          video.direction = 'sendrecv';
          this.take(audio, video);
          const mine = this.o.tracks();
          await Promise.all([audio.sender.replaceTrack(mine.audio), video.sender.replaceTrack(mine.video)]);
        }
        await this.pc.setLocalDescription(await this.pc.createAnswer());
        await this.send({ t: 'answer', sdp: this.pc.localDescription?.sdp ?? '', ...this.o.about() });
      }
      for (const c of this.early.splice(0)) await this.pc.addIceCandidate(c).catch(() => undefined);
    });
  }

  /** The microphone or camera changed; the connection stays as it is. */
  async replace(kind: 'audio' | 'video', track: MediaStreamTrack | null): Promise<void> {
    await (kind === 'audio' ? this.audio : this.video)?.sender.replaceTrack(track).catch(() => undefined);
  }

  /** Everyone sends to everyone, so the picture gets smaller when more people are in. A screen keeps its size, or nobody could read it. */
  async limit(people: number, screen: boolean): Promise<void> {
    const sender = this.video?.sender;
    const parameters = sender?.getParameters();
    if (!sender || !parameters?.encodings?.length) return;
    const [most, smaller] = people <= 1 ? [1_500_000, 1] : people <= 3 ? [500_000, 2] : [200_000, 3];
    parameters.encodings[0].maxBitrate = screen ? (people <= 1 ? 2_500_000 : people <= 3 ? 1_000_000 : 500_000) : most;
    parameters.encodings[0].scaleResolutionDownBy = screen ? 1 : smaller;
    parameters.encodings[0].maxFramerate = screen ? 15 : 30;
    await sender.setParameters(parameters).catch(() => undefined);
  }

  close(): void {
    this.closed = true;
    window.clearTimeout(this.gather);
    window.clearTimeout(this.lost);
    this.pc.ontrack = this.pc.onicecandidate = this.pc.onconnectionstatechange = null;
    this.pc.close();
  }
}
