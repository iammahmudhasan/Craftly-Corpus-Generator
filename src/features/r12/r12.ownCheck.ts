/**
 * Two transcript rules from the 21 Dec batch review (validate_zip.py codes):
 * - tools.result_without_call: every tool message answers a call an earlier assistant
 *   message made (a result for id "r1" when only "r2" was called is refused);
 * - check.answer_fails_own_check: a case whose check is { type: "number" } must show that
 *   number in its final assistant message, written whole (Bangla digits and thousands
 *   commas are fine, a shown rounding counts, but "৭৩,২২৭.`৮৪`" splits it into two numbers).
 * Holds and refusals are skipped. Identical copy in supabase/functions/corpus-upload/r12_own_check.ts,
 * Python in static-suite/r12_own_check.py.
 */
const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

type Msg = Record<string, unknown>;

function messagesOf(c: Record<string, unknown>): Msg[] {
  return Array.isArray(c.messages) ? (c.messages as Msg[]).filter((m) => m && typeof m === 'object') : [];
}

/** The id of a tool message that answers no earlier call, or null. */
export function resultWithoutCall(c: Record<string, unknown>): { index: number; id: string } | null {
  const called = new Set<string>();
  const msgs = messagesOf(c);
  for (let i = 0; i < msgs.length; i += 1) {
    const m = msgs[i];
    if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
      for (const tc of m.tool_calls as Msg[]) if (tc && typeof tc.id === 'string') called.add(tc.id.trim());
    }
    if (m.role === 'tool') {
      const id = typeof m.tool_call_id === 'string' ? m.tool_call_id.trim() : '';
      if (id && !called.has(id)) return { index: i, id };
    }
  }
  return null;
}

/** Numbers written in a text: Bangla digits read as ASCII, commas between digits dropped. */
export function numbersInText(text: string): { value: number; decimals: number }[] {
  let t = text.normalize('NFC');
  t = t.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
  t = t.replace(/(\d),(?=\d)/g, '$1');
  const out: { value: number; decimals: number }[] = [];
  for (const m of t.matchAll(/\d+(?:\.\d+)?/g)) {
    const dot = m[0].indexOf('.');
    out.push({ value: Number(m[0]), decimals: dot < 0 ? 0 : m[0].length - dot - 1 });
  }
  return out;
}

/** The final assistant message: the last one that makes no tool call. */
export function finalAssistantText(c: Record<string, unknown>): string {
  const msgs = messagesOf(c);
  for (let i = msgs.length - 1; i >= 0; i -= 1) {
    const m = msgs[i];
    if (m.role !== 'assistant' || typeof m.content !== 'string') continue;
    if (Array.isArray(m.tool_calls) && m.tool_calls.length) continue;
    return m.content;
  }
  return '';
}

function isHoldOrRefusal(c: Record<string, unknown>): boolean {
  const behaviour = typeof c.behaviour === 'string' ? c.behaviour : '';
  return c.task === 'abstain' || c.approach === 'abstain' || behaviour.startsWith('hold') || behaviour.startsWith('refus');
}

/** Markdown inside a number ("৭৩,২২৭.`৮৪`", "1`200"): the reader sees two pieces, not the number. */
export const SPLIT_NUMBER_RE = /[0-9০-৯][.,]?`[.,]?[0-9০-৯]/;

/** True when the text shows `value` whole, or a rounding of it to the decimals shown. */
export function textShowsNumber(text: string, value: number, tolerance = 1e-6): boolean {
  if (SPLIT_NUMBER_RE.test(text)) return false;
  return numbersInText(text).some((n) => {
    const diff = Math.abs(Math.abs(value) - n.value);
    return diff <= tolerance + 1e-9 || diff <= 0.5 * 10 ** -n.decimals + 1e-9;
  });
}

/** First problem, or null. */
export function validateOwnCheck(cid: string, c: Record<string, unknown>): string | null {
  const orphan = resultWithoutCall(c);
  if (orphan) {
    return `Case ${cid}: tool message ${orphan.index} answers tool_call_id "${orphan.id}", but no earlier assistant message made that call (tools.result_without_call)`;
  }
  const chk = c.check && typeof c.check === 'object' ? (c.check as Record<string, unknown>) : null;
  if (!chk || chk.type !== 'number' || isHoldOrRefusal(c)) return null;
  const raw = chk.value !== undefined ? chk.value : chk.expected;
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.replace(/,/g, '')) : NaN;
  if (!Number.isFinite(value)) return null;
  const final = finalAssistantText(c);
  if (!final.trim()) return null;
  const tolerance = typeof chk.tolerance === 'number' && chk.tolerance >= 0 ? chk.tolerance : 1e-6;
  const split = SPLIT_NUMBER_RE.exec(final);
  if (split) {
    return `Case ${cid}: the final assistant message splits a number with markdown ("${split[0]}"); write every number whole, with any backticks around it, not inside it (check.answer_fails_own_check)`;
  }
  if (textShowsNumber(final, value, tolerance)) return null;
  return `Case ${cid}: check.value ${value} is not written in the final assistant message; write the checked number whole (no backticks or spaces inside it) in the last answer (check.answer_fails_own_check)`;
}
