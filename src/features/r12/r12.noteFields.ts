/**
 * Case fields asked for in the CORPUS-NOTE-20DEC notes. A present field must be right;
 * from NOTE_FIELDS_REQUIRED_FROM every case needs script and every refusal (abstain)
 * needs refusal_kind ("new in the next batch").
 *   answer_span  {exhibit_id, char_start, char_end, occurrence?}: the exhibit text at that
 *                span (code points, like every other span) is the answer or is quoted word for
 *                word in the answer or final message, and when the
 *                text occurs more than once, occurrence names which one (1-based).
 *                Or a list (contract r12.5-intake/1) with spans_required: "one" (exactly one
 *                span, whose text the answer or final message quotes), "all" (2-8 spans,
 *                only enough together) or "any" (2-8 spans, each proves it alone). A span's
 *                own quote, if given, must equal its slice; spans never overlap. On a
 *                search_read_quote case every "all" span, and one "any" span, is quoted too.
 *   script       "bn" | "latin" | "romanised" | "mixed"
 *   refusal_kind entity_missing | relation_missing | conflict | superseded | empty_return |
 *                tool_error | timeout, only on abstain or hold_after_search cases. conflict
 *                needs a tool result with status conflict and conflicts[]; superseded a fact
 *                with status superseded; empty_return, tool_error and timeout a tool result
 *                with status none, error or timeout.
 * Identical copy in supabase/functions/corpus-upload/r12_note_fields.ts.
 */
export const VALID_SCRIPTS = new Set(['bn', 'latin', 'romanised', 'mixed']);
export const VALID_SPANS_REQUIRED = new Set(['one', 'all', 'any']);
const MAX_LIST_SPANS = 8;
export const VALID_REFUSAL_KINDS = new Set(['entity_missing', 'relation_missing', 'conflict', 'superseded', 'empty_return', 'tool_error', 'timeout']);
/** The tool status a refusal kind needs somewhere in the session. */
export const REFUSAL_KIND_STATUS: Record<string, string> = { conflict: 'conflict', empty_return: 'none', tool_error: 'error', timeout: 'timeout' };
const KINDS_TEXT = '"entity_missing", "relation_missing", "conflict", "superseded", "empty_return", "tool_error" or "timeout"';
const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

/**
 * Whitespace-, case- and Bangla-digit-insensitive form, for "is this text quoted in the answer".
 * Markdown marks (` and *) and curly quotes are folded on both sides, so `P4`, **৭৮০ টাকা** or
 * “notice” still quote P4, ৭৮০ টাকা and "notice".
 */
export function squashText(s: string): string {
  return s
    .normalize('NFC')
    .replace(/[`*]/g, '')
    .replace(/[“”„«»]/g, '"')
    .replace(/[‘’‚]/g, "'")
    .replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)))
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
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

function answerSpanError(cid: string, raw: unknown, answer: unknown, exhibitTexts: Map<string, string>, spoken: string): string | null {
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
  // The single form reads like a one-span list (late note): the span is the answer, or the answer quotes it.
  if (sliced !== ans && !spoken.includes(squashText(sliced))) {
    return `Case ${cid}: answer_span text "${sliced.slice(0, 60)}" is not in the answer or the final message; the span must be the exhibit words the answer quotes word for word (answer: "${ans.slice(0, 60)}")`;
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

function listSpanError(cid: string, list: unknown[], mode: unknown, exhibitTexts: Map<string, string>, spoken: string | null): string | null {
  if (!VALID_SPANS_REQUIRED.has(String(mode))) {
    return `Case ${cid}: an answer_span list needs spans_required: "one" (a single span holds the answer), "all" (the passages are only enough together) or "any" (each proves the answer alone)`;
  }
  if (mode === 'one' && list.length !== 1) return `Case ${cid}: spans_required "one" takes exactly one span in answer_span, got ${list.length}`;
  if (mode !== 'one' && (list.length < 2 || list.length > MAX_LIST_SPANS)) return `Case ${cid}: spans_required "${String(mode)}" takes 2 to ${MAX_LIST_SPANS} spans; use "one" for a single span`;
  const seen: Slice[] = [];
  const quoted: boolean[] = [];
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
      if (prev.exId === exId && (cs as number) < prev.end && prev.start < (ce as number)) return `Case ${cid}: answer_span[${i}] overlaps an earlier span in "${exId}"; record separate passages`;
    }
    seen.push({ exId, start: cs as number, end: ce as number });
    if (spoken !== null) quoted.push(spoken.includes(squashText(sliced)));
  }
  if (spoken !== null && quoted.length && !(mode === 'any' ? quoted.some(Boolean) : quoted.every(Boolean))) {
    return `Case ${cid}: the final answer must quote the exhibit text at answer_span${mode === 'any' ? ' (at least one span)' : ''} word for word`;
  }
  return null;
}

type Msg = Record<string, unknown>;

function finalText(c: Record<string, unknown>): string {
  const msgs = Array.isArray(c.messages) ? (c.messages as Msg[]) : [];
  const last = msgs[msgs.length - 1];
  return last && last.role === 'assistant' && typeof last.content === 'string' ? last.content : '';
}

function refusalKindNeedError(cid: string, c: Record<string, unknown>, kind: string): string | null {
  const msgs = Array.isArray(c.messages) ? (c.messages as Msg[]) : [];
  const need = REFUSAL_KIND_STATUS[kind];
  if (need && !msgs.some((m) => m && m.role === 'tool' && m.status === need)) {
    return `Case ${cid}: refusal_kind "${kind}" needs a tool message with status: "${need}"`;
  }
  if (kind === 'conflict' && !(Array.isArray(c.conflicts) && c.conflicts.length > 0)) return `Case ${cid}: refusal_kind "conflict" needs the disagreeing sources in conflicts[]`;
  if (kind === 'superseded' && !(Array.isArray(c.facts) && (c.facts as Msg[]).some((f) => f && f.status === 'superseded'))) {
    return `Case ${cid}: refusal_kind "superseded" needs a fact with status: "superseded"`;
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
  const isRefusal = c.task === 'abstain' || c.approach === 'abstain' || c.behaviour === 'hold_after_search';
  if (now >= NOTE_FIELDS_REQUIRED_FROM) {
    if (c.script === undefined || c.script === null || c.script === '') {
      return `Case ${cid}: script is required on every case: "bn" (Bangla script), "latin" (English/Latin text), "romanised" (Bangla in Latin letters) or "mixed" (Bangla and English together)`;
    }
    if (isRefusal && (c.refusal_kind === undefined || c.refusal_kind === null || c.refusal_kind === '')) {
      return `Case ${cid}: refusal_kind is required on every refusal: ${KINDS_TEXT}`;
    }
  }
  const spokenText = squashText(`${finalText(c)}\n${typeof c.answer === 'string' ? c.answer : JSON.stringify(c.answer ?? '')}`);
  if (Array.isArray(c.answer_span)) {
    const quoteAll = c.spans_required === 'one' || c.behaviour === 'search_read_quote';
    const err = listSpanError(cid, c.answer_span, c.spans_required, exhibitTexts, quoteAll ? spokenText : null);
    if (err) return err;
  } else if (c.answer_span !== undefined && c.answer_span !== null) {
    const err = answerSpanError(cid, c.answer_span, c.answer, exhibitTexts, spokenText);
    if (err) return err;
  }
  if (c.spans_required !== undefined && c.spans_required !== null && !Array.isArray(c.answer_span)) {
    return `Case ${cid}: spans_required goes with an answer_span list`;
  }
  if (c.script !== undefined && !VALID_SCRIPTS.has(String(c.script))) {
    return `Case ${cid}: script must be "bn", "latin", "romanised" or "mixed", got "${String(c.script).slice(0, 20)}"`;
  }
  // null means "not a refusal", the same as leaving the field out.
  if (c.refusal_kind !== undefined && c.refusal_kind !== null) {
    if (!VALID_REFUSAL_KINDS.has(String(c.refusal_kind))) {
      return `Case ${cid}: refusal_kind must be ${KINDS_TEXT}, got "${String(c.refusal_kind).slice(0, 30)}"`;
    }
    if (!isRefusal) return `Case ${cid}: refusal_kind belongs only on abstain or hold_after_search cases`;
    const needErr = refusalKindNeedError(cid, c, String(c.refusal_kind));
    if (needErr) return needErr;
  }
  return null;
}
