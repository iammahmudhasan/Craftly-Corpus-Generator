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
  last: { id?: string; body: string; sender_id: string; sender_name: string; event: boolean; deleted: boolean } | null;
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
  /** Was written before messages were locked. */
  before?: boolean;
}

/** A message the server has not confirmed yet. */
export interface OutgoingMessage extends ShownMessage {
  failed?: string;
  /** How much of its files has left, from 0 to 1. */
  progress?: number;
}
