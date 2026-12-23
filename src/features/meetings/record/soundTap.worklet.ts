/** Hands the mixed sound of a meeting to the recorder, in pieces of about a tenth of a second. */
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

const PIECE = 4_096;

class SoundTap extends AudioWorkletProcessor {
  private piece = new Float32Array(PIECE);
  private filled = 0;

  process(inputs: Float32Array[][]): boolean {
    const heard = inputs[0]?.[0];
    const frames = heard?.length ?? 128;
    if (heard) this.piece.set(heard, this.filled);
    this.filled += frames;
    if (this.filled >= PIECE) {
      this.port.postMessage(this.piece, [this.piece.buffer]);
      this.piece = new Float32Array(PIECE);
      this.filled = 0;
    }
    return true;
  }
}
registerProcessor('sound-tap', SoundTap);

export {};
