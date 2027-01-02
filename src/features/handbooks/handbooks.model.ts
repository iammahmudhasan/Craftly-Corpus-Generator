import { HANDBOOKS } from './handbooks.index';
import type { Block, Handbook, HandbookChange, HandbookEntry, HandbookPart, HandbookSource, Inline, MyPosition } from './handbooks.types';

/** Only web links open from a book; anything else stays plain text. */
export const safeHref = (href: string): string | null => (/^https?:\/\/[^\s"'<>]+$/i.test(href) ? href : null);

/** **bold**, `code` and [text](https://…) — the only marks a book uses. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let at = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > at) out.push({ kind: 'text', text: text.slice(at, m.index) });
    if (m[1] !== undefined) out.push({ kind: 'bold', text: m[1] });
    else if (m[2] !== undefined) out.push({ kind: 'code', text: m[2] });
    else {
      const href = safeHref(m[4]);
      out.push(href ? { kind: 'link', text: m[3], href } : { kind: 'text', text: m[3] });
    }
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) });
  return out;
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => parseInline(c.trim()));

/** The small part of Markdown the books are written in: headings, paragraphs, lists, tables, quotes. */
export function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (!line.trim()) {
      i += 1;
    } else if (heading) {
      blocks.push({ kind: 'heading', level: heading[1].length as 1 | 2 | 3, text: heading[2].trim() });
      i += 1;
    } else if (line.trim().startsWith('|')) {
      const rows: Inline[][][] = [];
      for (; i < lines.length && lines[i].trim().startsWith('|'); i += 1) {
        if (!/^\|?\s*:?-{3,}/.test(lines[i].trim())) rows.push(cells(lines[i]));
      }
      blocks.push({ kind: 'table', rows });
    } else if (/^(\d+\.|-)\s+/.test(line)) {
      const ordered = /^\d+\./.test(line);
      const items: Inline[][] = [];
      for (; i < lines.length && /^(\d+\.|-)\s+/.test(lines[i]); i += 1) items.push(parseInline(lines[i].replace(/^(\d+\.|-)\s+/, '')));
      blocks.push({ kind: 'list', ordered, items });
    } else if (line.startsWith('>')) {
      const text: string[] = [];
      for (; i < lines.length && lines[i].startsWith('>'); i += 1) text.push(lines[i].replace(/^>\s?/, ''));
      blocks.push({ kind: 'quote', parts: parseInline(text.join(' ')) });
    } else {
      const text: string[] = [];
      for (; i < lines.length && lines[i].trim() && !/^(#{1,3}\s|\||>|\d+\.\s|-\s)/.test(lines[i]); i += 1) text.push(lines[i].trim());
      blocks.push({ kind: 'para', parts: parseInline(text.join(' ')) });
    }
  }
  return blocks;
}

/** A book file: a small header (title, updated), then one part per level-one heading. */
export function parseHandbook(source: string): Handbook {
  const head = /^---\n([\s\S]*?)\n---\n/.exec(source.replace(/\r\n?/g, '\n'));
  const meta = Object.fromEntries((head?.[1] ?? '').split('\n').map((l) => l.split(/:\s*/, 2) as [string, string]));
  const parts: HandbookPart[] = [];
  for (const block of parseBlocks(head ? source.replace(/\r\n?/g, '\n').slice(head[0].length) : source)) {
    if (block.kind === 'heading' && block.level === 1) parts.push({ title: block.text, blocks: [] });
    else if (parts.length) parts[parts.length - 1].blocks.push(block);
  }
  return { title: meta.title ?? '', updated: meta.updated ?? '', parts };
}

/**
 * The reader's own area in the book of a position: the smaller heading with the area's English name, alone or followed by
 * " · " and the Bangla one. null when the position has no areas (the database says so) or `mine` is another position.
 */
export function ownArea(book: Handbook, key: string, mine: MyPosition | null): { title: string | null; blocks: Block[] } | null {
  if (!mine || ![mine.key, mine.side_key].includes(key)) return null;
  const own = key === mine.key;
  if (!(own ? mine.has_areas : mine.side_has_areas)) return null;
  const title = (own ? mine.area : mine.side_area) ?? null;
  const blocks = book.parts[0]?.blocks ?? [];
  const at = title === null ? -1 : blocks.findIndex((b) => b.kind === 'heading' && b.level === 3 && (b.text === title || b.text.startsWith(`${title} · `)));
  if (at < 0) return { title, blocks: [] };
  const end = blocks.findIndex((b, i) => i > at && b.kind === 'heading');
  return { title, blocks: blocks.slice(at + 1, end < 0 ? undefined : end) };
}

/** What is shown: the newest change made on the website, otherwise the file. */
export const currentSource = (file: string, change: HandbookChange | null): HandbookSource =>
  change?.body ? { text: change.body, seen: change.id, savedAt: change.saved_at } : { text: file, seen: change?.id ?? 0, savedAt: null };

/** The text of one part, without its own heading: what an editor writes in. */
export function partText(source: string, index: number): string {
  return source.replace(/\r\n?/g, '\n').split(/^# .*$/m)[index + 1]?.trim() ?? '';
}

/** The book with one part replaced; every other line stays as it was. */
export function replacePart(source: string, index: number, text: string): string {
  const pieces = source.replace(/\r\n?/g, '\n').split(/^(# .*)$/m);
  const at = 2 + index * 2;
  if (pieces[at] === undefined) throw new Error('This part is not in the book.');
  pieces[at] = `\n\n${text.replace(/\r\n?/g, '\n').trim()}\n\n`;
  return `${pieces.join('').trimEnd()}\n`;
}

export const draftDoc = (key: string, lang: string): string => `handbook:${key}:${lang}`;

/** Which parts of a book differ between two texts. */
export const changedParts = (was: string, is: string): number[] => [0, 1].filter((i) => partText(was, i) !== partText(is, i));

/** A single # starts a new part of the book, so inside a part it becomes a normal heading. */
export const asPart = (text: string): string => text.replace(/^#(?=\s)/gm, '##');

/** A book with an almost empty part is not published. */
export const tooShort = (source: string): boolean => [0, 1].some((i) => partText(source, i).length < 20);

/**
 * Which books someone may open. A member sees the published books of the positions they hold,
 * a chief or head every published book of any department (docs/decisions/0065), the Chairman and CEOs every book.
 * A book without a department is offered next to every department, and alone when there is none.
 */
export function visibleHandbooks(input: { mine: MyPosition | null; seesAll: boolean; leads: string | null; department: string | null }): HandbookEntry[] {
  const own = new Set([input.mine?.key, input.mine?.side_key].filter(Boolean));
  return HANDBOOKS.filter((h) => {
    if (h.department !== null && h.department !== input.department) return false;
    if (input.seesAll) return true;
    if (!h.published) return false;
    return own.has(h.key) || (h.department !== null && input.leads !== null);
  });
}

/** Opens on the reader's own book when there is one; a CEO looking at a department opens on that department. */
export const firstHandbook = (list: HandbookEntry[], mine: MyPosition | null): HandbookEntry | null =>
  list.find((h) => h.key === mine?.key && (h.department !== null || list.length === 1)) ?? list.find((h) => h.key === mine?.side_key) ?? list[0] ?? null;
