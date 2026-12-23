import { textParts } from './chat.model';
import type { MessageExtra } from './crypto/extra';

export interface RichPart {
  text: string;
  href?: string;
  /** The id of who is called by name. */
  mention?: string;
  style?: 'bold' | 'italic' | 'strike' | 'code';
}

const SIGNS: Record<string, NonNullable<RichPart['style']>> = { '*': 'bold', _: 'italic', '~': 'strike', '`': 'code' };
/** *bold* _italic_ ~struck~ `code`, only around whole words, as people know it from WhatsApp. */
const STYLED = /(^|[\s([{"'])([*_~`])(?!\s)([^\n]*?\S)\2(?=$|[\s)\]}"'.,!?:;])/g;

function styled(text: string): RichPart[] {
  const parts: RichPart[] = [];
  let from = 0;
  for (const m of text.matchAll(STYLED)) {
    const at = (m.index ?? 0) + m[1].length;
    if (at < from) continue;
    if (at > from) parts.push({ text: text.slice(from, at) });
    parts.push({ text: m[3], style: SIGNS[m[2]] });
    from = at + m[3].length + 2;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}

const plain = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Links, names and the four styles; nothing else in a message is interpreted. */
export function richParts(body: string, mentions: MessageExtra['mentions'] = []): RichPart[] {
  const names = [...mentions].sort((a, b) => b.name.length - a.name.length);
  const called = names.length ? new RegExp(`(@(?:${names.map((m) => plain(m.name)).join('|')}))`) : null;
  return textParts(body).flatMap((part): RichPart[] => {
    if (part.href) return [part];
    return (called ? part.text.split(called) : [part.text]).flatMap((piece) => {
      const who = piece.startsWith('@') ? names.find((m) => `@${m.name}` === piece) : undefined;
      return who ? [{ text: piece, mention: who.id }] : styled(piece);
    });
  });
}

/** What somebody types after an @ in front of the cursor, or null. */
export const callingAt = (text: string, caret: number): string | null => /(?:^|\s)@([^\s@]{0,30}(?: [^\s@]{1,30})?)$/.exec(text.slice(0, caret))?.[1] ?? null;
