import { useEffect, useRef, useState } from 'react';
import { voiceFile, type ReadyFile } from './prepare';

const MAX_SECONDS = 900;
export const STEP_MS = 80;
const BARS = 40;
const LEVELS = '0123456789abcdefghijklmnopqrstuv';
/** AAC plays on every phone; Opus where a browser cannot record that. */
const TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4'];

export const canRecord = () => typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

/** 0 to 1 as an ear hears it: a quiet room is flat, a normal voice fills half and more. */
export const loudness = (rms: number) => Math.min(1, Math.max(0, (20 * Math.log10(rms + 1e-6) + 50) / 38));

export interface Sample {
  /** Milliseconds of recording before it; pauses do not count. */
  at: number;
  level: number;
}

/** Forty bars from however many samples there were, as one letter each. */
export function barsOf(levels: ReadonlyArray<number>): string {
  if (!levels.length) return '';
  const top = Math.max(0.02, ...levels);
  return Array.from({ length: BARS }, (_, i) => {
    const from = Math.floor((i * levels.length) / BARS);
    const some = levels.slice(from, Math.max(from + 1, Math.floor(((i + 1) * levels.length) / BARS)));
    return LEVELS[Math.round((Math.max(...some) / top) * (LEVELS.length - 1))];
  }).join('');
}
export const barHeights = (bars: string): number[] => [...bars].map((c) => Math.max(0, LEVELS.indexOf(c)) / (LEVELS.length - 1));

export function microphoneProblem(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError') return 'The microphone is not allowed. Allow it for this site in the browser settings.';
  if (name === 'NotFoundError') return 'No microphone was found.';
  if (name === 'NotReadableError') return 'The microphone is used by another app.';
  return 'The recording could not be started.';
}

/** Records from the moment it is shown. */
export function useRecorder() {
  const [seconds, setSeconds] = useState(0);
  /** Read by the drawing on every frame, so it is not state. */
  const samples = useRef<Sample[]>([]);
  const [status, setStatus] = useState<'asking' | 'recording' | 'paused' | 'done' | 'failed'>('asking');
  const clock = useRef<() => number>(() => 0);
  const hold = useRef<(on: boolean) => void>(() => undefined);
  const [error, setError] = useState<string | null>(null);
  const finish = useRef<() => Promise<ReadyFile | null>>(async () => null);

  useEffect(() => {
    let live = true;
    let stopAll = () => undefined as void;
    void (async () => {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch (err) {
        if (live) {
          setError(microphoneProblem(err));
          setStatus('failed');
        }
        return;
      }
      if (!live) return stream.getTracks().forEach((t) => t.stop());
      const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32_000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const sound = new AudioContext();
      const analyser = sound.createAnalyser();
      analyser.fftSize = 1024;
      sound.createMediaStreamSource(stream).connect(analyser);
      const wave = new Float32Array(analyser.fftSize);
      let since = performance.now();
      let before = 0;
      let paused = false;
      let ended = false;
      const recorded = () => before + (paused || ended ? 0 : performance.now() - since);
      clock.current = recorded;
      const timer = window.setInterval(() => {
        if (paused) return;
        analyser.getFloatTimeDomainData(wave);
        samples.current.push({ at: recorded(), level: loudness(Math.sqrt(wave.reduce((n, v) => n + v * v, 0) / wave.length)) });
        const now = recorded() / 1000;
        setSeconds(Math.floor(now));
        if (now >= MAX_SECONDS) halt();
      }, STEP_MS);
      const stopped = new Promise<void>((done) => {
        recorder.onstop = () => done();
      });
      const halt = () => {
        if (ended) return;
        before = recorded();
        ended = true;
        window.clearInterval(timer);
        if (recorder.state !== 'inactive') recorder.stop();
        stream.getTracks().forEach((t) => t.stop());
        void sound.close();
        if (live) setStatus('done');
      };
      stopAll = halt;
      hold.current = (on) => {
        if (ended || on === paused) return;
        if (on) {
          before = recorded();
          recorder.pause();
        } else {
          since = performance.now();
          recorder.resume();
        }
        paused = on;
        // A muted track: nothing is listened to during a pause.
        stream.getAudioTracks().forEach((t) => (t.enabled = !on));
        setStatus(on ? 'paused' : 'recording');
      };
      finish.current = async () => {
        halt();
        await stopped;
        const length = before / 1000;
        if (length < 0.6 || !chunks.length) return null;
        return voiceFile(new Blob(chunks, { type: (recorder.mimeType || 'audio/webm').split(';')[0] }), length, barsOf(samples.current.map((s) => s.level)));
      };
      // Another app or a phone call takes the microphone: what was said until then is kept.
      stream.getAudioTracks()[0].onended = halt;
      recorder.start(1_000);
      setStatus('recording');
    })();
    return () => {
      live = false;
      stopAll();
    };
  }, []);
  return { seconds, samples, clock, status, error, pause: (on: boolean) => hold.current(on), finish: () => finish.current() };
}
