/**
 * Case fields asked for in the CORPUS-NOTE-20DEC notes. A present field must be right;
 * from NOTE_FIELDS_REQUIRED_FROM every case needs script and every refusal (abstain)
 * needs refusal_kind ("new in the next batch").
 *   answer_span  {exhibit_id, char_start, char_end, occurrence?}: the exhibit text at that
 *                span (code points, like every other span) equals the answer, and when the
 *                text occurs more than once, occurrence names which one (1-based).
 *                Or a list of 2-8 such spans with spans_required: "all" (only enough
 *                together, kept in the source's order) or "any" (each proves it alone);
 *                list spans need not equal the answer, but a span's own quote, if given,
 *                must equal its slice.
 *   script       "bn" | "latin" | "romanised" | "mixed"
 *   refusal_kind "entity_missing" (the thing is not in the sources) | "relation_missing"
 *                (the thing is there, the asked fact about it is not), only on abstain cases.
 * Identical copy in supabase/functions/corpus-upload/r12_note_fields.ts.
 */
export const VALID_SCRIPTS = new Set(['bn', 'latin', 'romanised', 'mixed']);
export const VALID_SPANS_REQUIRED = new Set(['all', 'any']);
const MAX_LIST_SPANS = 8;
export const VALID_REFUSAL_KINDS = new Set(['entity_missing', 'relation_missing']);
/** Uploads from this moment (00:00 Dhaka, 22 Dec 2026) must carry script and refusal_kind. */
export const NOTE_FIELDS_REQUIRED_FROM = Date.parse('2026-12-21T18:00:00Z');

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

interface Slice {
  exId: string;
  start: number;
  end: number;
}

function listSpanError(cid: string, list: unknown[], mode: unknown, exhibitTexts: Map<string, string>): string | null {
  if (!VALID_SPANS_REQUIRED.has(String(mode))) {
    return `Case ${cid}: an answer_span list needs spans_required: "all" (the passages are only enough together) or "any" (each proves the answer alone)`;
  }
  if (list.length < 2 || list.length > MAX_LIST_SPANS) return `Case ${cid}: an answer_span list holds 2 to ${MAX_LIST_SPANS} spans; use one object for a single span`;
  const seen: Slice[] = [];
  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return `Case ${cid}: answer_span[${i}] must be an object {exhibit_id, char_start, char_end}`;
    const span = raw as Record<string, unknown>;
    const exId = typeof span.exhibit_id === 'string' ? span.exhibit_id.trim() : '';
    const text = exhibitTexts.get(exId);
    if (text === undefined) return `Case ${cid}: answer_span[${i}] references unknown exhibit_id "${exId}"`;
    const points = Array.from(text);
    const cs = span.char_start;
    const ce = span.char_end;
    if (!Number.isInteger(cs) || !Number.isInteger(ce) || (cs as number) < 0 || (cs as number) >= (ce as number) || (ce as number) > points.length) {
      return `Case ${cid}: answer_span[${i}] char_start/char_end must be integers with 0 <= char_start < char_end <= ${points.length}`;
    }
    const sliced = points.slice(cs as number, ce as number).join('');
    const own = span.quote ?? span.text;
    if (own !== undefined && own !== sliced) return `Case ${cid}: answer_span[${i}] quote must equal exhibit[char_start:char_end] ("${sliced.slice(0, 60)}")`;
    if (span.occurrence !== undefined) {
      const starts = startsOf(points, Array.from(sliced));
      const occ = span.occurrence;
      if (!Number.isInteger(occ) || (occ as number) < 1 || starts[(occ as number) - 1] !== cs) {
        return `Case ${cid}: answer_span[${i}].occurrence ${String(occ)} does not start at char_start ${cs}`;
      }
    }
    for (const prev of seen) {
      if (prev.exId !== exId) continue;
      if ((cs as number) < prev.end && prev.start < (ce as number)) return `Case ${cid}: answer_span[${i}] overlaps an earlier span in "${exId}"; record separate passages`;
      if (mode === 'all' && (cs as number) < prev.start) return `Case ${cid}: answer_span[${i}] comes before an earlier span in "${exId}"; keep the source's own order`;
    }
    seen.push({ exId, start: cs as number, end: ce as number });
  }
  return null;
}

/** Returns the first problem with the optional note fields, or null. */
export function validateNoteFields(
  cid: string,
  c: Record<string, unknown>,
  exhibitTexts: Map<string, string>,
  now: number = Date.now()
): string | null {
  const isRefusal = c.task === 'abstain' || c.approach === 'abstain';
  if (now >= NOTE_FIELDS_REQUIRED_FROM) {
    if (c.script === undefined || c.script === null || c.script === '') {
      return `Case ${cid}: script is required on every case: "bn" (Bangla script), "latin" (English/Latin text), "romanised" (Bangla in Latin letters) or "mixed" (Bangla and English together)`;
    }
    if (isRefusal && (c.refusal_kind === undefined || c.refusal_kind === null || c.refusal_kind === '')) {
      return `Case ${cid}: refusal_kind is required on every refusal: "entity_missing" (the thing is not in the sources) or "relation_missing" (the thing is there, the asked fact about it is not)`;
    }
  }
  if (Array.isArray(c.answer_span)) {
    const err = listSpanError(cid, c.answer_span, c.spans_required, exhibitTexts);
    if (err) return err;
  } else if (c.answer_span !== undefined && c.answer_span !== null) {
    const err = answerSpanError(cid, c.answer_span, c.answer, exhibitTexts);
    if (err) return err;
  }
  if (c.spans_required !== undefined && !Array.isArray(c.answer_span)) {
    return `Case ${cid}: spans_required goes with an answer_span list (two or more passages)`;
  }
  if (c.script !== undefined && !VALID_SCRIPTS.has(String(c.script))) {
    return `Case ${cid}: script must be "bn", "latin", "romanised" or "mixed", got "${String(c.script).slice(0, 20)}"`;
  }
  if (c.refusal_kind !== undefined) {
    if (!VALID_REFUSAL_KINDS.has(String(c.refusal_kind))) {
      return `Case ${cid}: refusal_kind must be "entity_missing" or "relation_missing", got "${String(c.refusal_kind).slice(0, 30)}"`;
    }
    if (!isRefusal) return `Case ${cid}: refusal_kind belongs only on abstain cases`;
  }
  return null;
}
