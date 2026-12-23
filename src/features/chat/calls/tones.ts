/** Ringing, made here so no file has to load. Without a tap on the page before, a browser may keep it silent. */
export function ring(kind: 'incoming' | 'outgoing'): () => void {
  let sound: AudioContext;
  try {
    // Its own kind of output: on Android a call must not go on in the one that rang on the loudspeaker.
    sound = new AudioContext({ latencyHint: 'playback' });
  } catch {
    return () => undefined;
  }
  const beep = (at: number, length: number, notes: number[], loud: number) => {
    for (const note of notes) {
      const tone = sound.createOscillator();
      const volume = sound.createGain();
      tone.frequency.value = note;
      volume.gain.setValueAtTime(0, at);
      volume.gain.linearRampToValueAtTime(loud, at + 0.03);
      volume.gain.setValueAtTime(loud, at + length - 0.06);
      volume.gain.linearRampToValueAtTime(0, at + length);
      tone.connect(volume).connect(sound.destination);
      tone.start(at);
      tone.stop(at + length);
    }
  };
  const turn = () => {
    const now = sound.currentTime + 0.05;
    if (kind === 'outgoing') beep(now, 1.1, [425], 0.05);
    else {
      [0, 0.22, 0.44].forEach((d, i) => beep(now + d, 0.2, [[659, 784, 988][i]], 0.14));
      [1, 1.22, 1.44].forEach((d, i) => beep(now + d, 0.2, [[659, 784, 988][i]], 0.14));
      if (document.visibilityState === 'visible') navigator.vibrate?.([500, 250, 500]);
    }
  };
  turn();
  const timer = window.setInterval(turn, 3_000);
  return () => {
    window.clearInterval(timer);
    navigator.vibrate?.(0);
    void sound.close();
  };
}
