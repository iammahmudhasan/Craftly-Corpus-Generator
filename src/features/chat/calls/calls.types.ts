export interface CallPerson {
  user_id: string;
  name: string;
  title: string;
  /** One of their devices rings, or did. */
  rang: boolean;
  avatar_url: string | null;
  state: 'ringing' | 'in' | 'left' | 'declined';
  device: string | null;
  joined_at: string | null;
}

export interface CallView {
  id: string;
  unit_key: string;
  kind: 'direct' | 'group';
  group_name: string | null;
  video: boolean;
  started_by: string;
  answered: boolean;
  ended: boolean;
  /** Still within the time it rings. */
  rings: boolean;
  people: CallPerson[];
}

export interface CallNote {
  id: number;
  note_id: string;
  from_user: string;
  from_device: string;
  body: string;
}

/** What arrives on the live topic: look again, or a note right away. */
export interface Nudge {
  call?: string;
  to?: string;
  note?: CallNote;
}

export interface CallState extends CallView {
  /** False when this person joined on another device, or was taken out. */
  here: boolean;
  notes: CallNote[];
}

/** `cam`: a picture is sent. `screen`: it is the screen, not a face. Pages from before screens leave it out. */
export interface Showing {
  mic: boolean;
  cam: boolean;
  screen?: boolean;
}

/** What two pages tell each other, always locked. */
export type Signal =
  | ({ t: 'offer' | 'answer'; sdp: string; key: string } & Showing)
  | { t: 'ice'; list: RTCIceCandidateInit[] }
  /** Please offer again: the connection was lost. */
  | { t: 'again' }
  | ({ t: 'state' } & Showing);

export interface Remote {
  device: string;
  userId: string;
  stream: MediaStream;
  link: 'connecting' | 'open' | 'lost';
  mic: boolean;
  cam: boolean;
  screen: boolean;
}

/** `quiet`: at the ear, or in a headset. */
export type Route = 'quiet' | 'speaker';

export interface CallNow {
  route: Route | null;
  /** Held to the ear, not a headset. */
  ear: boolean;
  /** The others may be heard now. */
  audible: boolean;
  view: CallView | null;
  /** The chat it is made from, until the server has answered. */
  to: { name: string; title: string | null };
  unitKey: string;
  video: boolean;
  stage: 'starting' | 'waiting' | 'connected' | 'ended';
  /** When it was answered. */
  since: number | null;
  mic: boolean;
  cam: boolean;
  /** Own screen instead of the camera. */
  screen: boolean;
  /** The phone's back camera is on. */
  back: boolean;
  local: MediaStream;
  remotes: Remote[];
  notice: string | null;
}
