/** Where recordings lie in the private storage of this browser, until they are downloaded. */
export const FOLDER = 'meeting-recordings';

export type ToWorker =
  | { start: { folder: string; name: string; width: number; height: number; fps: number; bitrate: number; rate: number } }
  | { frame: VideoFrame }
  | { sound: Float32Array<ArrayBuffer>; at: number }
  | { stop: true }
  | { recover: { folder: string } };
export type FromWorker = { ready: true } | { tick: true } | { bytes: number } | { done: string | null } | { recovered: string[] } | { failed: string };

export interface RecordNow {
  state: 'off' | 'starting' | 'on' | 'saving';
  since: number;
  bytes: number;
  problem: string | null;
  /** Finished films that were handed to the downloads. */
  saved: string[];
}
