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
