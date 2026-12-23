import type { MessageExtra } from './crypto/extra';
import type { FileNote } from './crypto/files';
import type { ChatUnitMember, UnitChatMessage } from '../../lib/workspaceChat';

export type ChatKind = 'room' | 'direct' | 'group';

/** One line of `my_chat_list`. A room comes without a name: the website names it. */
export interface ChatListRow {
  key: string;
  kind: ChatKind;
  unread: number;
  name: string | null;
  title: string | null;
  avatar_url: string | null;
  other_id: string | null;
  /** The other person was removed from the company. */
  gone: boolean;
  admin: boolean;
  people: number | null;
  at: string | null;
  last: { id?: string; body: string; sender_id: string; sender_name: string; event: boolean; deleted: boolean; edit?: { note: string; body: string } | null } | null;
  /** The note of the group's picture; the picture itself is read once (about.controller). */
  photo?: string | null;
  /** The group with everybody: nobody leaves it. */
  everyone?: boolean;
  admins_send?: boolean;
  members_edit?: boolean;
  members_add?: boolean;
  vanish_days?: number | null;
  muted?: boolean;
  pinned_at?: string | null;
  archived?: boolean;
  /** Marked as unread by hand. */
  marked?: boolean;
  /** Somebody called this person by name in what is unread. */
  mentioned?: boolean;
}

export type ChatPrefsChange = Partial<{ mute_hours: number; pinned: boolean; archived: boolean; unread: boolean }>;
export type ChatOption = 'admins_send' | 'members_edit' | 'members_add' | 'vanish_days';

/** A locked reaction, changed text or vote (crypto/extra.ts). Without a body it was taken back. */
export interface ChatMark {
  message_id: string;
  user_id: string;
  kind: 'react' | 'edit' | 'vote';
  unit_key: string;
  message_at: string;
  note_id: string;
  body: string | null;
  updated_at: string;
}

export interface ChatState {
  marker: string;
  /** The newest message there is. */
  last?: string | null;
  seen: Record<string, number>;
  pins?: string[];
  starred?: string[];
  hidden?: string[];
}

export interface ChatListAnswer {
  can_start: boolean;
  chats: ChatListRow[];
}

export interface ChatEntry extends Omit<ChatListRow, 'name' | 'people'> {
  name: string;
  people: number;
  /** A room's people, already known; a group's are read when its page opens. */
  members: ChatUnitMember[];
}

/** Something Craftly offers. */
export interface CatalogItem {
  id: string;
  name: string;
  about: string;
  price: string;
  link: string;
}
export interface Catalog {
  can_edit: boolean;
  items: CatalogItem[];
}
export interface ChatPerson {
  id: string;
  name: string;
  title: string;
  avatar_url: string | null;
}

export interface GroupPerson extends ChatPerson {
  admin: boolean;
}

/** A message as this device can show it. */
export interface ShownMessage extends UnitChatMessage {
  /** Without a state the text can be read. */
  state?: 'opening' | 'waiting' | 'refused';
  files?: FileNote[];
  extra?: MessageExtra;
  edited?: boolean;
  /** Emoji and who gave it, the most given first. */
  reactions?: { emoji: string; by: string[] }[];
  votes?: { by: string; choices: number[] }[];
  /** Was written before messages were locked. */
  before?: boolean;
}

/** A message the server has not confirmed yet. */
export interface OutgoingMessage extends ShownMessage {
  failed?: string;
  /** How much of its files has left, from 0 to 1. */
  progress?: number;
}
