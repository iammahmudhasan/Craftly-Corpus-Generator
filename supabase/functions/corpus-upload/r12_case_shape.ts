// The "shape" of a case: its first question and last answer with every number masked, reduced
// to five 32-bit keys (MinHash over word trigrams, five bands of six). Two cases that differ
// only in names and numbers share at least one key; cases written separately almost never do.
// The database compares the keys with every earlier upload (measure_case_shapes, ADR 0019).
// Shared byte for byte with the edge copy (r12_case_shape.ts).

const NUMBERS = /[0-9\u09E6-\u09EF]+(?:[.,][0-9\u09E6-\u09EF]+)*/g;
const TOKENS = /[a-z_]+|[\u0980-\u09FF]+|#/g;
const BANDS = 5;
const ROWS = 6;
const MAX_TOKENS = 4000;
const MIN_TRIGRAMS = 8;

function mix(h: number): number {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

function hashText(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const SEEDS = Array.from({ length: BANDS * ROWS }, (_, i) => mix(Math.imul(i + 1, 0x9e3779b1)));

function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((p) => (p && typeof p === 'object' ? String((p as { text?: unknown }).text ?? '') : String(p))).join(' ');
}

/** Five signed 32-bit keys, or none when the case has too few words to compare. */
export function shapeKeys(question: string, answer: string): number[] {
  const text = `${question} ${answer}`.normalize('NFC').toLowerCase().replace(NUMBERS, '#');
  const words = (text.match(TOKENS) ?? []).slice(0, MAX_TOKENS).map(hashText);
  const trigrams = new Set<number>();
  for (let i = 0; i + 2 < words.length; i++) trigrams.add(mix(words[i] ^ mix(words[i + 1] ^ mix(words[i + 2]))));
  if (trigrams.size < MIN_TRIGRAMS) return [];
  const mins = new Uint32Array(SEEDS.length).fill(0xffffffff);
  for (const t of trigrams) {
    for (let i = 0; i < SEEDS.length; i++) {
      const v = mix(t ^ SEEDS[i]);
      if (v < mins[i]) mins[i] = v;
    }
  }
  return Array.from({ length: BANDS }, (_, b) => {
    let h = b + 1;
    for (let r = 0; r < ROWS; r++) h = mix(h ^ mins[b * ROWS + r]);
    return h | 0;
  });
}

export function caseShapeKeys(c: Record<string, unknown>): number[] {
  const messages = (Array.isArray(c.messages) ? c.messages : []) as { role?: unknown; content?: unknown }[];
  const question = contentText(messages.find((m) => m?.role === 'user')?.content);
  const answer = messages.filter((m) => m?.role === 'assistant').map((m) => contentText(m.content)).filter((t) => t.trim()).pop() ?? '';
  return shapeKeys(question, answer);
}
