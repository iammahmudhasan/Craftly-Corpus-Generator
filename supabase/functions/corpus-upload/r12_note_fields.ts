/**
 * Optional case fields asked for in CORPUS-NOTE-20DEC. Checked only when present, so
 * archives without them still pass; a present field must be right.
 *   answer_span  {exhibit_id, char_start, char_end, occurrence?}: the exhibit text at that
 *                span (code points, like every other span) equals the answer, and when the
 *                text occurs more than once, occurrence names which one (1-based).
 *   script       "bn" | "latin" | "romanised"
 *   refusal_kind "missing_entity" | "missing_relation", only on abstain cases.
 * Identical copy in supabase/functions/corpus-upload/r12_note_fields.ts.
 */
export const VALID_SCRIPTS = new Set(['bn', 'latin', 'romanised']);
export const VALID_REFUSAL_KINDS = new Set(['missing_entity', 'missing_relation']);

function startsOf(haystack: string[], needle: string[]): number[] {
  const out: number[] = [];
  if (needle.length === 0) return out;
  for (let i = 0; i + needle.length <= haystack.length; i++) {
    let ok = true;
    for (let j = 0; j < needle.length && ok; j++) ok = haystack[i + j] === needle[j];
    if (ok) out.push(i);
  }
  return out;
}

function answerSpanError(cid: string, raw: unknown, answer: unknown, exhibitTexts: Map<string, string>): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return `Case ${cid}: answer_span must be an object {exhibit_id, char_start, char_end, occurrence}`;
  const span = raw as Record<string, unknown>;
  const exId = typeof span.exhibit_id === 'string' ? span.exhibit_id.trim() : '';
  const text = exhibitTexts.get(exId);
  if (text === undefined) return `Case ${cid}: answer_span references unknown exhibit_id "${exId}"`;
  const cs = span.char_start;
  const ce = span.char_end;
  const points = Array.from(text);
  if (!Number.isInteger(cs) || !Number.isInteger(ce) || (cs as number) < 0 || (cs as number) >= (ce as number) || (ce as number) > points.length) {
    return `Case ${cid}: answer_span char_start/char_end must be integers with 0 <= char_start < char_end <= ${points.length}`;
  }
  const sliced = points.slice(cs as number, ce as number).join('');
  const ans = typeof answer === 'string' ? answer.trim() : String(answer ?? '').trim();
  if (sliced !== ans) {
    return `Case ${cid}: answer_span text "${sliced.slice(0, 60)}" must equal the answer "${ans.slice(0, 60)}" exactly`;
  }
  const starts = startsOf(points, Array.from(sliced));
  const occ = span.occurrence ?? 1;
  if (!Number.isInteger(occ) || (occ as number) < 1) return `Case ${cid}: answer_span.occurrence must be an integer >= 1`;
  if (starts.length > 1 && span.occurrence === undefined) {
    return `Case ${cid}: the answer occurs ${starts.length} times in "${exId}"; answer_span.occurrence must say which one`;
  }
  if (starts[(occ as number) - 1] !== cs) {
    return `Case ${cid}: answer_span.occurrence ${occ} does not start at char_start ${cs} (occurrences start at ${starts.slice(0, 5).join(', ')})`;
  }
  return null;
}

/** Returns the first problem with the optional note fields, or null. */
export function validateNoteFields(cid: string, c: Record<string, unknown>, exhibitTexts: Map<string, string>): string | null {
  if (c.answer_span !== undefined && c.answer_span !== null) {
    const err = answerSpanError(cid, c.answer_span, c.answer, exhibitTexts);
    if (err) return err;
  }
  if (c.script !== undefined && !VALID_SCRIPTS.has(String(c.script))) {
    return `Case ${cid}: script must be "bn", "latin" or "romanised", got "${String(c.script).slice(0, 20)}"`;
  }
  if (c.refusal_kind !== undefined) {
    if (!VALID_REFUSAL_KINDS.has(String(c.refusal_kind))) {
      return `Case ${cid}: refusal_kind must be "missing_entity" or "missing_relation", got "${String(c.refusal_kind).slice(0, 30)}"`;
    }
    if (c.task !== 'abstain' && c.approach !== 'abstain') return `Case ${cid}: refusal_kind belongs only on abstain cases`;
  }
  return null;
}
