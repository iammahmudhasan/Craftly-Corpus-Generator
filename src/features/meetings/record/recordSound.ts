import tapUrl from './soundTap.worklet.ts?worker&url';

export interface Mixer {
  rate: number;
  /** The tracks to hear from now on. */
  hear: (tracks: MediaStreamTrack[]) => void;
  wake: () => void;
  close: () => void;
}

/** All voices of a meeting as one sound. Nothing of it is played: the meeting plays them already. */
export async function mixSound(onPiece: (piece: Float32Array<ArrayBuffer>) => void): Promise<Mixer> {
  const context = new AudioContext({ latencyHint: 'playback' });
  try {
    await context.audioWorklet.addModule(tapUrl);
  } catch (err) {
    void context.close();
    throw err;
  }
  const tap = new AudioWorkletNode(context, 'sound-tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
  tap.port.onmessage = (e: MessageEvent<Float32Array<ArrayBuffer>>) => onPiece(e.data);
  // Several who speak at once do not become a rattle.
  const calm = new DynamicsCompressorNode(context, { threshold: -14, ratio: 6, attack: 0.004, release: 0.2 });
  calm.connect(tap);
  // Its output is silence; without a way to the end some browsers do not run it.
  tap.connect(context.destination);
  const heard = new Map<MediaStreamTrack, MediaStreamAudioSourceNode>();
  void context.resume();
  return {
    rate: context.sampleRate,
    hear: (tracks) => {
      const now = new Set(tracks);
      heard.forEach((node, track) => {
        if (now.has(track)) return;
        node.disconnect();
        heard.delete(track);
      });
      for (const track of now) {
        if (heard.has(track) || track.readyState === 'ended') continue;
        const node = context.createMediaStreamSource(new MediaStream([track]));
        node.connect(calm);
        heard.set(track, node);
      }
    },
    // A telephone call stops the sound of the page; it goes on afterwards.
    wake: () => void (context.state !== 'running' && context.resume().catch(() => undefined)),
    close: () => {
      heard.forEach((node) => node.disconnect());
      tap.port.onmessage = null;
      void context.close().catch(() => undefined);
    },
  };
}
