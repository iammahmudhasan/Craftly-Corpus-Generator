import { attach, connectionOptions, onlyVp8 } from '../../../lib/frameStreams';
import { DEVICE, type Media } from '../meetings.service';

export type Sent = 'mic' | 'cam' | 'screen';

/** Three sizes of a camera picture; everybody takes the one that fits their tile. The media server prefers earlier letters. */
const SIZES: RTCRtpEncodingParameters[] = [
  { rid: 'a', scaleResolutionDownBy: 1, maxBitrate: 1_200_000 },
  { rid: 'b', scaleResolutionDownBy: 2, maxBitrate: 400_000 },
  { rid: 'c', scaleResolutionDownBy: 4, maxBitrate: 130_000 },
];
const LOST_MS = 5_000;
const CONNECT_MS = 15_000;

/** The media server is public and answers wherever it is called from, so it need not know all addresses of this page. */
export function gathered(pc: RTCPeerConnection, atMost = 100): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((done) => {
    const timer = window.setTimeout(done, atMost);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState !== 'complete') return;
      window.clearTimeout(timer);
      done();
    });
  });
}

/** Silence costs almost nothing: Opus may stop sending it. */
const quietSilence = (sdp: string) => sdp.replace(/useinbandfec=1(?!;usedtx)/g, 'useinbandfec=1;usedtx=1');

/** Sends one thing (microphone, camera, or a screen with its sound) over a connection of its own. */
export class Sender {
  private readonly pc: RTCPeerConnection;
  private readonly rows: { sender: RTCRtpSender; tr: RTCRtpTransceiver; sound: boolean }[] = [];
  private lost: number | undefined;
  private closed = false;

  constructor(readonly kind: Sent, tracks: MediaStreamTrack[], servers: RTCIceServer[], worker: Worker, private readonly media: Media, private readonly onLost: () => void) {
    this.pc = new RTCPeerConnection({ iceServers: servers, bundlePolicy: 'max-bundle', ...connectionOptions() });
    for (const track of tracks) {
      const sound = kind === 'screen' && track.kind === 'audio';
      const tr = this.pc.addTransceiver(track, { direction: 'sendonly', ...(kind === 'cam' ? { sendEncodings: SIZES } : kind === 'screen' && !sound ? { sendEncodings: [{ maxBitrate: 2_500_000, maxFramerate: 15 }] } : {}) });
      if (track.kind === 'video') onlyVp8(tr);
      attach(tr.sender, worker, `send ${DEVICE} ${sound ? 'sound' : kind}`);
      this.rows.push({ sender: tr.sender, tr, sound });
    }
    this.pc.onconnectionstatechange = () => {
      const state = this.pc.connectionState;
      window.clearTimeout(this.lost);
      if (state === 'failed') this.lost = window.setTimeout(() => this.giveUp(), 0);
      else if (state === 'disconnected') this.lost = window.setTimeout(() => this.giveUp(), LOST_MS);
    };
  }

  private giveUp(): void {
    if (this.closed) return;
    this.close();
    this.onLost();
  }

  async start(): Promise<void> {
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await gathered(this.pc);
    if (this.closed) return;
    const { sdp } = await this.media.publish(this.kind, this.pc.localDescription?.sdp ?? '', this.rows.map((r) => ({ mid: r.tr.mid ?? '', sound: r.sound })));
    if (this.closed) return;
    await this.pc.setRemoteDescription({ type: 'answer', sdp: quietSilence(sdp) });
    if (this.pc.connectionState !== 'connected') this.lost ??= window.setTimeout(() => this.pc.connectionState !== 'connected' && this.giveUp(), CONNECT_MS);
  }

  async replace(track: MediaStreamTrack | null): Promise<void> {
    await this.rows[0]?.sender.replaceTrack(track).catch(() => undefined);
  }

  /** How loud the own microphone is, 0 to 1. */
  async level(): Promise<number> {
    let level = 0;
    (await this.pc.getStats().catch(() => null))?.forEach((s: { type: string; audioLevel?: number }) => {
      if (s.type === 'media-source' && typeof s.audioLevel === 'number') level = s.audioLevel;
    });
    return level;
  }

  close(): void {
    this.closed = true;
    window.clearTimeout(this.lost);
    this.pc.onconnectionstatechange = null;
    this.pc.close();
  }
}
