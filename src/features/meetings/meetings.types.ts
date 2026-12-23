import type { ChatPerson } from '../chat';

export type Repeats = 'none' | 'daily' | 'weekly';

export interface MeetingCard {
  id: string;
  code: string;
  title: string;
  /** False when it was started at once. */
  planned: boolean;
  starts_at: string;
  minutes: number;
  repeats: Repeats;
  everyone: boolean;
  /** Who has only the link is let in by a host. */
  lobby: boolean;
  begun_at: string | null;
  ended_at: string | null;
  by: string;
  host: boolean;
  invited: number;
  here: ChatPerson[];
}
export interface MeetingDoor extends MeetingCard {
  entry: 'in' | 'ask' | 'early' | 'locked' | 'ended';
}
export interface MeetingPlan {
  title: string;
  /** Null begins it now. */
  starts_at: string | null;
  minutes: number;
  repeats: Repeats;
  everyone: boolean;
  lobby: boolean;
  people: ChatPerson[];
}

/** What a person sends. `sound` is what goes with a screen. */
export type Kind = 'mic' | 'cam' | 'screen' | 'sound';

export interface MeetPerson {
  user_id: string;
  name: string;
  title: string;
  avatar_url: string | null;
  host: boolean;
  state: 'away' | 'waiting' | 'in' | 'removed';
  device: string | null;
  identity: string | null;
  joined_at: string;
  /** The microphone is on. */
  mic: boolean;
  hand_at: string | null;
  /** Null when not sent; the number changes with every new connection. */
  mic_v: number | null;
  cam_v: number | null;
  screen_v: number | null;
  screen_sound: boolean;
  /** This page records the meeting. */
  recording: boolean;
}

export interface MeetKey {
  id: string;
  seq: number;
  made_by: string;
  proof: string;
  signature: string;
  sealed: string | null;
  /** The pages it was made for. */
  devices: string[];
}
export interface MeetRules {
  locked: boolean;
  lobby: boolean;
  members_share: boolean;
}
export interface MeetState {
  id: string;
  state: 'in' | 'waiting' | 'removed' | 'away';
  ended: boolean;
  code: string;
  title: string;
  rev: number;
  begun_at: string;
  rules: MeetRules;
  key: MeetKey | null;
  people: MeetPerson[];
}
export interface MeetNote {
  /** Null for a reaction, which is not kept. */
  id: number | null;
  note_id: string;
  from_user: string;
  body: string;
  at: string;
}
export type MeetBeat = { state: 'in'; rev: number; notes: MeetNote[] } | { state: 'waiting' | 'removed' | 'away'; ended: boolean };

/** What arrives live. With `rev` it is a change that must follow the last one. */
export interface MeetSignal {
  meet?: string;
  rev?: number;
  person?: MeetPerson;
  rules?: MeetRules;
  key?: MeetKey;
  note?: MeetNote;
  ended?: boolean;
  mute?: boolean;
  stop_screen?: boolean;
  look?: boolean;
}

export interface MeetLine {
  id: string;
  from: string;
  text: string;
  at: string;
  failed?: boolean;
}

export type HostAction = 'admit' | 'admit_all' | 'refuse' | 'remove' | 'mute' | 'mute_all' | 'stop_screen' | 'lower_hand' | 'host' | 'unhost' | 'lock' | 'unlock' | 'lobby' | 'no_lobby' | 'members_share' | 'hosts_share' | 'end' | 'cancel';
