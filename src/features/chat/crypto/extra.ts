/** What a message can carry besides its text and files. Locked and signed with the text. */
export interface Poll {
  options: string[];
  /** More than one answer. */
  many: boolean;
}
/** The text is its title. Everybody answers with one of `EVENT_ANSWERS`. */
export interface EventNote {
  at: string;
  place?: string;
}
export interface Place {
  lat: number;
  lng: number;
  /** In metres, as the device said. */
  accuracy?: number;
}
export interface Contact {
  id: string;
  name: string;
  title: string;
}
export interface CatalogNote {
  name: string;
  about: string;
  price: string;
  link: string;
}
export interface MessageExtra {
  forwarded?: boolean;
  /** Who is called by name in the text. */
  mentions?: { id: string; name: string }[];
  /** The text is the question. */
  poll?: Poll;
  event?: EventNote;
  place?: Place;
  contacts?: Contact[];
  item?: CatalogNote;
}

export const EVENT_ANSWERS = ['Going', 'Maybe', 'Cannot come'];
/** What people can choose under a message. */
export const choicesOf = (extra?: MessageExtra): Poll | null => extra?.poll ?? (extra?.event ? { options: EVENT_ANSWERS, many: false } : null);
/** Shown as a card: its text alone cannot be changed. */
export const isCard = (extra?: MessageExtra): boolean => Boolean(extra && (extra.poll || extra.event || extra.place || extra.contacts || extra.item));
export const MAX_CONTACTS = 10;
export const safeLink = (link: string): string => (/^https:\/\/[^\s<>"]+$/.test(link) && link.length <= 500 ? link : '');

export const MAX_OPTIONS = 12;
export const MAX_OPTION_LETTERS = 100;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const line = (value: unknown, most: number): string => (typeof value === 'string' ? value.trim().slice(0, most) : '');
const within = (value: unknown, most: number): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= most;

/** As somebody else's page wrote it: only what has the right form is kept. */
export function readExtra(value: unknown): MessageExtra | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const extra: MessageExtra = {};
  if (v.forwarded === true) extra.forwarded = true;
  if (Array.isArray(v.mentions)) {
    const mentions = v.mentions.slice(0, 50).flatMap((m: Record<string, unknown> | null) => (m && UUID.test(String(m.id)) && typeof m.name === 'string' && m.name ? [{ id: String(m.id), name: m.name.slice(0, 120) }] : []));
    if (mentions.length) extra.mentions = mentions;
  }
  const poll = v.poll as { options?: unknown; many?: unknown } | undefined;
  if (poll && Array.isArray(poll.options)) {
    const options = poll.options.filter((o): o is string => typeof o === 'string' && o.trim() !== '').slice(0, MAX_OPTIONS).map((o) => o.slice(0, MAX_OPTION_LETTERS));
    if (options.length >= 2) extra.poll = { options, many: poll.many === true };
  }
  const event = v.event as Record<string, unknown> | undefined;
  if (event && typeof event.at === 'string' && Number.isFinite(Date.parse(event.at))) extra.event = { at: new Date(event.at).toISOString(), ...(line(event.place, 200) ? { place: line(event.place, 200) } : {}) };
  const place = v.place as Record<string, unknown> | undefined;
  if (place && within(place.lat, 90) && within(place.lng, 180)) extra.place = { lat: place.lat, lng: place.lng, ...(within(place.accuracy, 1e6) ? { accuracy: Math.abs(place.accuracy) } : {}) };
  if (Array.isArray(v.contacts)) {
    const contacts = v.contacts.slice(0, MAX_CONTACTS).flatMap((c: Record<string, unknown> | null) => (c && UUID.test(String(c.id)) && line(c.name, 120) ? [{ id: String(c.id), name: line(c.name, 120), title: line(c.title, 120) }] : []));
    if (contacts.length) extra.contacts = contacts;
  }
  const item = v.item as Record<string, unknown> | undefined;
  if (item && line(item.name, 120)) extra.item = { name: line(item.name, 120), about: line(item.about, 500), price: line(item.price, 60), link: safeLink(line(item.link, 500)) };
  return Object.keys(extra).length ? extra : null;
}

// Reactions, changed texts and votes ----------------------------------------------------------------

/** A sign nobody types, so a message can never be taken for a mark, nor a mark for a message. */
const MARK = '\u0001';
export type MarkValue = { kind: 'react'; emoji: string } | { kind: 'edit'; text: string; mentions?: MessageExtra['mentions'] } | { kind: 'vote'; choices: number[] };

/** The message it belongs to is inside the lock, so the server cannot move a mark to another one. */
export const writeMark = (messageId: string, value: MarkValue): string => MARK + JSON.stringify([messageId, value]);

export function readMark(text: string, messageId: string, kind: string): MarkValue | null {
  if (!text.startsWith(MARK)) return null;
  try {
    const [id, value] = JSON.parse(text.slice(1)) as [string, MarkValue];
    if (id !== messageId || value?.kind !== kind) return null;
    if (value.kind === 'react') return typeof value.emoji === 'string' && value.emoji.length > 0 && value.emoji.length <= 24 ? value : null;
    if (value.kind === 'edit') return typeof value.text === 'string' ? { kind: 'edit', text: value.text.slice(0, 4000), mentions: readExtra({ mentions: value.mentions })?.mentions } : null;
    if (value.kind === 'vote') return Array.isArray(value.choices) ? { kind: 'vote', choices: [...new Set(value.choices.filter((c) => Number.isInteger(c) && c >= 0 && c < MAX_OPTIONS))] } : null;
  } catch {
    // Not in the right form.
  }
  return null;
}
export const isMark = (text: string) => text.startsWith(MARK);
