import type { ChatUnitDefinition, UnitChatMessage } from '../../lib/workspaceChat';
import { isLocked } from './crypto/primitives';
import type { FileNote } from './crypto/files';
import type { Reading } from './crypto/keyring';
import type { ChatEntry, ChatListRow, ShownMessage } from './chat.types';

const HASH = '#chat/';

export const chatHash = (key: string) => `${HASH}${key}`;

export function chatKeyFromHash(hash: string): string | null {
  if (!hash.startsWith(HASH)) return null;
  try {
    return decodeURIComponent(hash.slice(HASH.length)) || null;
  } catch {
    return null;
  }
}

/** The id behind the key of a private chat or a group. */
export const chatIdOf = (key: string) => key.replace(/^chat:/, '');

const ROOM_NAMES: Record<string, string> = { Board: 'Board', CEO: 'CEO and chiefs', Members: 'Members', Security: 'Security Team', Intelligence: 'Intelligence Team', Everyone: 'Everyone' };

/** Names the rooms. A room the page does not know yet is left out until its people are read. */
export function toChatEntries(rows: ReadonlyArray<ChatListRow>, units: ReadonlyArray<ChatUnitDefinition>): ChatEntry[] {
  return rows.flatMap((row): ChatEntry[] => {
    if (row.kind !== 'room') return [{ ...row, name: row.name ?? 'Chat', people: row.people ?? 2, members: [] }];
    const unit = units.find((u) => u.unitKey === row.key);
    return unit ? [{ ...row, name: ROOM_NAMES[unit.label] ?? unit.label, title: unit.subtitle, people: unit.memberCount, members: unit.members }] : [];
  });
}

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const daysAgo = (at: Date, now: Date) => Math.round((midnight(now) - midnight(at)) / 86_400_000);

export function clock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** The time in the list: the hour today, then the day, then the date. */
export function listTime(iso: string | null, now = new Date()): string {
  const d = new Date(iso ?? '');
  if (Number.isNaN(d.getTime())) return '';
  const ago = daysAgo(d, now);
  if (ago <= 0) return clock(d.toISOString());
  if (ago === 1) return 'Yesterday';
  if (ago < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}

/** The day between messages. */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const ago = daysAgo(d, now);
  if (ago <= 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  if (ago < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

const CLOSED = { opening: 'Encrypted message', waiting: 'Waiting for this message', refused: 'This message could not be checked' } as const;
export const closedText = (state: keyof typeof CLOSED) => CLOSED[state];

export const seconds = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;

export function fileSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** A message in one line: its text, or what came with it. */
export function inShort(text: string, files: ReadonlyArray<FileNote> = []): string {
  if (text || !files.length) return text;
  const [first] = files;
  if (first.kind === 'voice') return `Voice message ${seconds(first.seconds ?? 0)}`;
  if (files.length > 1 && files.every((f) => f.kind === 'image')) return `${files.length} photos`;
  const name = first.kind === 'image' ? 'Photo' : first.kind === 'video' ? 'Video' : first.name;
  return files.length > 1 ? `${name} and ${files.length - 1} more` : name;
}

/** The rows with their text, as far as this device has unlocked them. A quote is taken from the message it answers. */
export function toShown(rows: ReadonlyArray<UnitChatMessage>, peek: (row: UnitChatMessage) => Reading | null): ShownMessage[] {
  const shown = rows.map((row): ShownMessage => {
    if (row.is_event || row.deleted_at) return row;
    if (!isLocked(row.body)) return { ...row, before: true };
    const reading = peek(row);
    if (reading?.state !== 'open') return { ...row, body: '', state: reading?.state ?? 'opening', reply_preview: null };
    return { ...row, body: reading.text, reply_to_id: reading.replyTo, files: reading.files };
  });
  const byId = new Map(shown.map((m) => [m.id, m]));
  return shown.map((m) => {
    if (m.before || m.state || m.deleted_at || !m.reply_to_id) return m;
    const answered = byId.get(m.reply_to_id);
    const quote = answered?.deleted_at ? 'Deleted message' : answered && !answered.state ? inShort(answered.body, answered.files).slice(0, 140) : (m.reply_preview ?? 'Earlier message');
    return { ...m, reply_preview: quote };
  });
}

export interface PastCall {
  video: boolean;
  /** How long it was; null when nobody answered. */
  length: string | null;
}
/** The line that the database writes when a call is over (settle_call). */
export function callOf(body: string): PastCall | null {
  const [, kind, length] = /^made a (video|voice) call, (no answer|\d+ (?:s|min))$/.exec(body) ?? [];
  return kind ? { video: kind === 'video', length: length === 'no answer' ? null : length } : null;
}
export function callText({ video, length }: PastCall, own: boolean): string {
  if (!length && !own) return video ? 'Missed video call' : 'Missed voice call';
  return `${video ? 'Video call' : 'Voice call'}, ${length ?? 'no answer'}`;
}

export function lastLine(chat: Pick<ChatEntry, 'last' | 'kind'>, userId: string): string {
  const { last, kind } = chat;
  if (!last) return kind === 'direct' ? 'Write the first message' : 'No messages yet';
  const own = last.sender_id === userId;
  const call = last.event ? callOf(last.body) : null;
  if (call) return callText(call, own);
  if (last.event) return `${own ? 'You' : last.sender_name} ${last.body}`;
  const text = last.deleted ? 'Deleted message' : last.body;
  if (own) return `You: ${text}`;
  return kind === 'direct' ? text : `${last.sender_name.split(' ')[0]}: ${text}`;
}

export type ThreadItem<M extends ShownMessage = ShownMessage> =
  | { type: 'day'; id: string; label: string }
  | { type: 'event'; id: string; message: M }
  /** From here on messages are locked. */
  | { type: 'locked'; id: string }
  /** `first`: begins a run of one person, so it shows who writes. */
  | { type: 'message'; id: string; message: M; first: boolean };

export function threadItems<M extends ShownMessage>(messages: ReadonlyArray<M>, now = new Date()): ThreadItem<M>[] {
  const items: ThreadItem<M>[] = [];
  let day = '';
  let sender = '';
  let before = false;
  for (const message of messages) {
    const label = dayLabel(message.created_at, now);
    if (label !== day) {
      items.push({ type: 'day', id: `day-${message.id}`, label });
      day = label;
      sender = '';
    }
    if (message.is_event) {
      items.push({ type: 'event', id: message.id, message });
      sender = '';
    } else {
      if (before && !message.before && !message.deleted_at) {
        items.push({ type: 'locked', id: `locked-${message.id}` });
        sender = '';
      }
      if (!message.deleted_at) before = Boolean(message.before);
      items.push({ type: 'message', id: message.id, message, first: message.sender_id !== sender });
      sender = message.sender_id;
    }
  }
  return items;
}

/**
 * How many people saw each of the caller's messages. The server counts the last twenty; whoever saw
 * a later message has seen the earlier ones too.
 */
export function seenByMessage(own: ReadonlyArray<{ id: string }>, counts: Readonly<Record<string, number>>): Record<string, number> {
  const seen: Record<string, number> = {};
  let atLeast = 0;
  for (let i = own.length - 1; i >= 0; i--) {
    atLeast = Math.max(atLeast, counts[own[i].id] ?? 0);
    seen[own[i].id] = atLeast;
  }
  return seen;
}

/** Newest messages replace what is shown; earlier ones the reader loaded stay. */
export function mergeLatest<M extends UnitChatMessage>(shown: ReadonlyArray<M>, latest: ReadonlyArray<M>): M[] {
  if (!latest.length) return [];
  return [...shown.filter((m) => m.created_at < latest[0].created_at), ...latest];
}

export type TextPart = { text: string; href?: string };

/** Web addresses in a message become links; nothing else is interpreted. */
export function textParts(body: string): TextPart[] {
  const parts: TextPart[] = [];
  let from = 0;
  for (const match of body.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
    const href = match[0].replace(/[.,;:!?)\]}'।]+$/, '');
    const at = match.index ?? 0;
    if (at > from) parts.push({ text: body.slice(from, at) });
    parts.push({ text: href, href });
    from = at + href.length;
  }
  if (from < body.length) parts.push({ text: body.slice(from) });
  return parts;
}

const NAME_COLORS = ['text-rose-700', 'text-blue-700', 'text-amber-800', 'text-violet-700', 'text-teal-700', 'text-orange-700', 'text-pink-700', 'text-indigo-700'];

/** A person keeps one colour in every group. */
export function nameColor(id: string): string {
  let sum = 0;
  for (const c of id) sum = (sum * 31 + c.charCodeAt(0)) >>> 0;
  return NAME_COLORS[sum % NAME_COLORS.length];
}
