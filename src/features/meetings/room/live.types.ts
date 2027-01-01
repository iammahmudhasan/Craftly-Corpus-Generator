import type { Media } from '../meetings.service';
import type { Size } from './layout';
import type { OpenKey } from './meetKey';
import type { Receiver } from './receiver';
import type { Sender, Sent } from './sender';

/** What the one meeting of this page holds open: the connections, the keys and the timers. */
export interface Live {
  id: string;
  media: Media;
  worker: Worker;
  servers: Promise<RTCIceServer[]>;
  senders: Map<Sent, Sender>;
  /** The cameras a recording of this page needs, besides those on the screen. */
  filmed: Map<string, Size>;
  receiver: Receiver;
  mic: MediaStreamTrack | null;
  rev: number;
  after: number;
  keys: Map<string, OpenKey>;
  key: OpenKey | null;
  /** The newest key of the meeting, also when it was made before this page came. The next one follows it. */
  newest: { id: string; seq: number } | null;
  /** Everybody seen in this meeting; only they can make its keys. */
  identities: Set<string>;
  timers: { beat?: number; key?: number; use?: number; level?: number };
  reading: Promise<void> | null;
  notes: Set<string>;
  /** When each connection was last made anew, and how often lately. */
  tries: Map<Sent, { at: number; n: number }>;
  stop: (() => void)[];
}
