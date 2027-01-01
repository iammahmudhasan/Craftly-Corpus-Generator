// Repairs that keep a case consistent with itself after its page text or its digits were put
// in normal form. The edge copy is written by scripts/lib/r12-replay-copies.mjs.
type Rec = Record<string, unknown>;

/** Points an answer_span at its own quote when the page moved under it. Only a quote found once counts. */
export function repairAnswerSpans(c: Rec, exhibitTexts: Map<string, string>): boolean {
  const spans = Array.isArray(c.answer_span) ? c.answer_span : [c.answer_span];
  let changed = false;
  for (const raw of spans) {
    if (!raw || typeof raw !== 'object') continue;
    const span = raw as Rec;
    const text = exhibitTexts.get(typeof span.exhibit_id === 'string' ? span.exhibit_id.trim() : '');
    const quote = typeof span.quote === 'string' ? span.quote : '';
    if (!text || !quote || typeof span.char_start !== 'number' || typeof span.char_end !== 'number') continue;
    const points = Array.from(text);
    if (points.slice(span.char_start, span.char_end).join('') === quote) continue;
    const at = text.indexOf(quote);
    if (at < 0 || text.indexOf(quote, at + 1) >= 0) continue;
    const start = Array.from(text.slice(0, at)).length;
    span.char_start = start;
    span.char_end = start + Array.from(quote).length;
    changed = true;
  }
  return changed;
}

/** When the digits of an exact answer were rewritten, its expected value is rewritten with it. */
export function followExactAnswer(check: Rec, before: unknown, after: unknown, convert: (s: string) => string): boolean {
  if (check.type !== 'exact' || typeof before !== 'string' || typeof after !== 'string' || before === after) return false;
  let changed = false;
  for (const key of ['expected', 'value']) {
    const value = check[key];
    if (typeof value !== 'string') continue;
    const next = value.trim() === before.trim() ? after : convert(value);
    if (next === value || next.trim() !== after.trim()) continue;
    check[key] = next;
    changed = true;
  }
  return changed;
}

/**
 * Matches the words a case quotes from its pages, where they hold letters and digits ("opened in
 * 2015"). Digits in a quote are the page's: they are not rewritten and not counted as mixed.
 * The global flag is for replace(); null when the case quotes nothing of the kind.
 */
export function quotedWithDigits(c: Rec, exhibitTexts: Map<string, string>): RegExp | null {
  const quotes = new Set<string>();
  const add = (q: string) => {
    const t = q.trim();
    if (t.length <= 600 && /[0-9\u09E6-\u09EF]/.test(t) && /[A-Za-z\u0985-\u09B9]/.test(t)) quotes.add(t);
  };
  for (const raw of Array.isArray(c.answer_span) ? c.answer_span : [c.answer_span]) {
    const span = (raw && typeof raw === 'object' ? raw : {}) as Rec;
    const text = exhibitTexts.get(typeof span.exhibit_id === 'string' ? span.exhibit_id.trim() : '');
    if (text && typeof span.char_start === 'number' && typeof span.char_end === 'number') {
      add(Array.from(text).slice(span.char_start, span.char_end).join(''));
    }
  }
  for (const key of ['passages', 'citations', 'noise']) {
    for (const q of Array.isArray(c[key]) ? (c[key] as (Rec | null)[]) : []) if (typeof q?.quote === 'string') add(q.quote);
  }
  if (quotes.size === 0) return null;
  const longestFirst = [...quotes].sort((a, b) => b.length - a.length);
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(longestFirst.map((q) => q.split(/\s+/).map(escape).join('\\s+')).join('|'), 'g');
}

/** A text without the passages it quotes, for the check that prose uses one kind of digit. */
export const withoutQuotes = (text: string, quotes: RegExp | null): string => (quotes ? text.replace(quotes, ' ') : text);
