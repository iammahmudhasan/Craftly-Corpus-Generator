/** What a message can carry besides its text and files. Locked and signed with the text. */
export interface Poll {
  options: string[];
  /** More than one answer. */
  many: boolean;
}
export interface MessageExtra {
  forwarded?: boolean;
  /** Who is called by name in the text. */
  mentions?: { id: string; name: string }[];
  /** The text is the question. */
  poll?: Poll;
}

export const MAX_OPTIONS = 12;
export const MAX_OPTION_LETTERS = 100;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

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
