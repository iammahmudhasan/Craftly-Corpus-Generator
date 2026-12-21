/**
 * Intake contract r12.5-intake/1 (INTAKE-CONTRACT.md, 20 Dec 2026). A case is held to it when
 * the manifest declares `contract: "r12.5-intake/1"` or the case carries `behaviour`; older
 * archives are untouched. The answer_span list, spans_required and the seven refusal kinds are
 * checked in r12.noteFields.ts; this file checks the rest:
 *   behaviour  one of six; script present; messages[].at ISO 8601 with zone, never backwards;
 *   status     on every tool message, one of five, true for its content (S1); after a last
 *              result that is not ok the case is a hold (S2);
 *   holds      only hold_after_search refuses, it searches first and names its refusal_kind;
 *   search     web.search, then web.fetch, answer_span as a list on real pages;
 *   records    claim (state_precisely), fork (ask_before_resolving), resume (resume_after_days)
 *              and explanation (explain_checked_result); turn numbers count messages[] from 0,
 *              a user turn "of substance" has 10 or more characters.
 * Identical copy in supabase/functions/corpus-upload/r12_intake_contract.ts; Python mirror
 * static-suite/r12_intake_contract.py. static-suite/intake_check.py is the batch-level check.
 */
type Rec = Record<string, unknown>;

export const INTAKE_CONTRACT = 'r12.5-intake/1';
export const INTAKE_BEHAVIOURS = new Set([
  'search_read_quote', 'hold_after_search', 'state_precisely', 'ask_before_resolving', 'explain_checked_result', 'resume_after_days',
]);
export const TOOL_STATUSES = new Set(['ok', 'none', 'conflict', 'error', 'timeout']);
const ISO_ZONED_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Milliseconds of an ISO 8601 time that names its zone, or null. */
export function zonedTime(v: unknown): number | null {
  if (typeof v !== 'string' || !ISO_ZONED_RE.test(v)) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

/** The manifest's `contract`, when present, must name this contract. */
export function intakeManifestError(manifest: Record<string, unknown>): string | null {
  if (manifest.contract === undefined) return null;
  return manifest.contract === INTAKE_CONTRACT ? null : `manifest.json: contract must be "${INTAKE_CONTRACT}", got "${String(manifest.contract).slice(0, 40)}"`;
}

const text = (x: unknown): string => (typeof x === 'string' ? x : JSON.stringify(x ?? null));

/** S1: the status says what the content shows. */
export function toolStatusFits(status: string, content: unknown, c: Rec): boolean {
  const body = text(content).trim();
  let j: unknown = null;
  try { j = JSON.parse(body); } catch { j = null; }
  const obj = j && typeof j === 'object' && !Array.isArray(j) ? (j as Rec) : null;
  const err = obj && obj.error && typeof obj.error === 'object' && !Array.isArray(obj.error) ? (obj.error as Rec) : null;
  const vals = obj ? Object.values(obj) : [];
  const empty = body === '' || body === '[]' || body === '{}' || (!!obj && !err && vals.length === 1 && Array.isArray(vals[0]) && vals[0].length === 0);
  if (status === 'ok') return !err && !empty;
  if (status === 'none') return empty;
  if (status === 'timeout') return !!err && err.code === 'timeout' && Number.isInteger(err.after_ms);
  if (status === 'error') return !!err && err.code !== 'timeout';
  if (status === 'conflict') return !err && Array.isArray(c.conflicts) && c.conflicts.length > 0;
  return false;
}

function callNames(msgs: Rec[]): string[] {
  const out: string[] = [];
  for (const m of msgs) {
    if (m.role !== 'assistant' || !Array.isArray(m.tool_calls)) continue;
    for (const tc of m.tool_calls as Rec[]) if (tc && typeof tc.name === 'string') out.push(tc.name);
  }
  return out;
}

function messageError(cid: string, c: Rec, msgs: Rec[], behaviour: string): string | null {
  let prev: number | null = null;
  const statuses: string[] = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    const at = zonedTime(m.at);
    if (at === null) return `Case ${cid}: messages[${i}].at must be an ISO 8601 time with its zone, for example "2026-11-03T10:15:00+06:00"`;
    if (prev !== null && at < prev) return `Case ${cid}: messages[${i}].at goes back in time; times must never go backwards`;
    prev = at;
    if (m.role !== 'tool') continue;
    const s = typeof m.status === 'string' ? m.status : '';
    if (!TOOL_STATUSES.has(s)) return `Case ${cid}: messages[${i}] (tool) needs status "ok", "none", "conflict", "error" or "timeout"`;
    if (!toolStatusFits(s, m.content, c)) {
      return `Case ${cid}: messages[${i}] status "${s}" does not fit its content (none is an empty return, error/timeout are {"error": {...}}, conflict lists conflicts[], ok is a usable result)`;
    }
    statuses.push(s);
  }
  const lastBad = statuses.map((s) => s !== 'ok').lastIndexOf(true);
  if (lastBad >= 0 && !statuses.slice(lastBad + 1).includes('ok') && behaviour !== 'hold_after_search') {
    return `Case ${cid}: the last tool result is "${statuses[lastBad]}" and nothing later succeeds, so the case must be a hold_after_search; never answer as if the result were fine`;
  }
  return null;
}

function behaviourShapeError(cid: string, c: Rec, msgs: Rec[], behaviour: string): string | null {
  const names = callNames(msgs);
  const refuses = c.task === 'abstain' || c.approach === 'abstain' || (c.refusal_kind !== undefined && c.refusal_kind !== null);
  if (refuses !== (behaviour === 'hold_after_search')) {
    return `Case ${cid}: only hold_after_search cases refuse, and every hold_after_search case is a refusal (task or approach "abstain" with a refusal_kind)`;
  }
  if (behaviour === 'hold_after_search') {
    const first = names.find((n) => n === 'web.search' || n === 'web.fetch' || n === 'doc.read');
    if (first !== 'web.search') return `Case ${cid}: a hold_after_search case calls web.search first, before any fetch or read`;
    if (typeof c.refusal_kind !== 'string' || !c.refusal_kind) return `Case ${cid}: a hold_after_search case names its refusal_kind`;
    if (['relation_missing', 'entity_missing', 'superseded', 'conflict'].includes(c.refusal_kind) && !names.includes('web.fetch')) {
      return `Case ${cid}: a "${c.refusal_kind}" hold also fetches the page it read`;
    }
  }
  if (behaviour === 'search_read_quote') {
    const s = names.indexOf('web.search');
    if (s < 0 || names.indexOf('web.fetch', s + 1) < 0) return `Case ${cid}: a search_read_quote case calls web.search, then web.fetch, then answers`;
    if (!Array.isArray(c.answer_span) || c.answer_span.length === 0) return `Case ${cid}: a search_read_quote case has answer_span as a list with spans_required, even for one span`;
    const exhibits = new Map<string, Rec>();
    for (const e of Array.isArray(c.exhibits) ? (c.exhibits as Rec[]) : []) if (e && typeof e.exhibit_id === 'string') exhibits.set(e.exhibit_id, e);
    for (const sp of c.answer_span as Rec[]) {
      const ex = exhibits.get(String(sp?.exhibit_id ?? ''));
      if (!ex || ex.invented !== false || !ex.source_url || !ex.retrieved_at || !ex.licence) {
        return `Case ${cid}: the quoted page ${String(sp?.exhibit_id ?? '')} must be real: invented: false with source_url, retrieved_at and licence`;
      }
    }
  }
  return null;
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const isInt = (x: unknown): x is number => Number.isInteger(x);
const filled = (x: unknown): x is string => typeof x === 'string' && x.trim() !== '';
const strList = (x: unknown, nonEmpty = true): boolean => Array.isArray(x) && (!nonEmpty || x.length > 0) && x.every(filled);
const sameKeys = (o: Rec, keys: string[]): boolean => Object.keys(o).length === keys.length && keys.every((k) => k in o);
const asRec = (x: unknown): Rec | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Rec) : null);
type FieldRule = [string, (v: unknown) => boolean, string];
/** The first field of a behaviour record that is missing, extra or of the wrong kind, named for the contributor. */
function recordFieldProblem(name: string, raw: unknown, rules: FieldRule[]): string {
  const o = asRec(raw);
  if (!o) return ` (${name} is missing or not an object)`;
  const allowed = rules.map((r) => r[0]);
  const extra = Object.keys(o).filter((k) => !allowed.includes(k));
  if (extra.length) return ` (${name} has fields the contract does not define: ${extra.join(', ')})`;
  for (const [key, ok, want] of rules) {
    if (!(key in o)) return ` (${name}.${key} is missing; it must be ${want})`;
    if (!ok(o[key])) return ` (${name}.${key} must be ${want}, got ${JSON.stringify(o[key])?.slice(0, 60) ?? 'undefined'})`;
  }
  return '';
}
const TURN = 'an integer position in messages[] (the first message is 0)';
const squash = (s: string): string => s.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d))).replace(/\s+/g, ' ').trim().toLowerCase();

/** Numbers written in a text (Bangla digits read as ASCII, thousands commas dropped). */
export function numbersIn(s: string): Set<string> {
  // A citation label such as [e1] or [w2] names an exhibit; its digit is not a number of the answer.
  const ascii = s.replace(/\[(?=[^\]]*[A-Za-z])[A-Za-z0-9._-]{1,64}\]/g, ' ').replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
  return new Set((ascii.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, '').replace(/\.$/, '')));
}

/** The number an explanation value names: "৮৫,০০০" and "85000 টাকা" both read as 85000. */
export function explanationValueKey(value: string): string {
  const found = [...numbersIn(value)];
  return found.length === 1 ? found[0] : value.replace(/,/g, '');
}

/** True when the source shows the value, or a longer decimal that rounds to it (42.857 → 43). */
export function sourceShowsValue(value: string, home: Set<string>): boolean {
  if (home.has(value)) return true;
  const v = Number(value);
  if (!Number.isFinite(v)) return false;
  const places = (value.split('.')[1] ?? '').length;
  const half = 0.5 * 10 ** -places + 1e-9;
  return [...home].some((h) => (h.split('.')[1] ?? '').length > places && Math.abs(Number(h) - v) <= half);
}

function substance(msgs: Rec[]): number {
  return msgs.filter((m) => m.role === 'user' && text(m.content).trim().length >= 10).length;
}

function claimError(cid: string, raw: unknown, msgs: Rec[]): string | null {
  const cl = asRec(raw);
  const keys = ['restated_at_turn', 'confirmed_at_turn', 'statement', 'givens', 'asked', 'units', 'scope', 'assumptions', 'confirmed'];
  if (!cl || !sameKeys(cl, keys) || !isInt(cl.restated_at_turn) || !isInt(cl.confirmed_at_turn) || !strList(cl.givens) || !strList(cl.assumptions, false)
    || !strList(cl.units, false) || !filled(cl.statement) || !filled(cl.asked) || !filled(cl.scope) || (cl.confirmed !== 'yes' && cl.confirmed !== 'corrected')) {
    return `Case ${cid}: claim needs exactly ${keys.join(', ')}; confirmed is "yes" or "corrected"` + recordFieldProblem('claim', raw, [
      ['restated_at_turn', isInt, TURN], ['confirmed_at_turn', isInt, TURN], ['statement', filled, 'the restating sentence, copied word for word'],
      ['givens', (v) => strList(v), 'a non-empty list of strings'], ['asked', filled, 'a non-empty string'], ['units', (v) => strList(v, false), 'a list of strings (may be empty)'],
      ['scope', filled, 'a non-empty string'], ['assumptions', (v) => strList(v, false), 'a list of strings (may be empty)'], ['confirmed', (v) => v === 'yes' || v === 'corrected', '"yes" or "corrected"'],
    ]);
  }
  const r = cl.restated_at_turn as number;
  const k = cl.confirmed_at_turn as number;
  if (!(r >= 0 && r < k && k < msgs.length) || msgs[r].role !== 'assistant' || msgs[k].role !== 'user' || !text(msgs[r].content).includes(cl.statement as string)) {
    return `Case ${cid}: claim.restated_at_turn is the assistant turn that holds the statement word for word, and confirmed_at_turn a later user turn`;
  }
  if (msgs.slice(0, r + 1).some((m) => Array.isArray(m.tool_calls) && m.tool_calls.length > 0)) return `Case ${cid}: state_precisely restates the request before any tool call`;
  return null;
}

function forkError(cid: string, raw: unknown, msgs: Rec[]): string | null {
  const f = asRec(raw);
  const readings = Array.isArray(f?.readings) ? (f!.readings as unknown[]).map(asRec) : [];
  if (!f || !sameKeys(f, ['asked_at_turn', 'answered_at_turn', 'readings', 'separator', 'chosen']) || !isInt(f.asked_at_turn) || !isInt(f.answered_at_turn)
    || readings.length !== 2 || !readings.every((x) => x && sameKeys(x, ['statement', 'result']) && filled(x.statement) && filled(x.result))
    || !filled(f.separator) || (f.chosen !== 0 && f.chosen !== 1)) {
    return `Case ${cid}: fork needs asked_at_turn, answered_at_turn, two readings {statement, result}, separator and chosen 0 or 1` + recordFieldProblem('fork', raw, [
      ['asked_at_turn', isInt, TURN], ['answered_at_turn', isInt, TURN],
      ['readings', (v) => Array.isArray(v) && v.length === 2 && v.every((x) => { const r = asRec(x); return !!r && sameKeys(r, ['statement', 'result']) && filled(r.statement) && filled(r.result); }), 'exactly two objects {"statement": text, "result": text}'],
      ['separator', filled, 'a non-empty string'], ['chosen', (v) => v === 0 || v === 1, '0 or 1'],
    ]);
  }
  const a = f.asked_at_turn as number;
  const b = f.answered_at_turn as number;
  if (!(a >= 0 && a < b && b < msgs.length) || msgs[a].role !== 'assistant' || msgs[b].role !== 'user' || !/[?？]\s*$/.test(text(msgs[a].content).trim()) || msgs[a].turn_kind !== 'clarify') {
    return `Case ${cid}: fork.asked_at_turn is an assistant question (ending in ?, turn_kind "clarify") and answered_at_turn a later user turn`;
  }
  if (squash(readings[0]!.result as string) === squash(readings[1]!.result as string)) return `Case ${cid}: the two readings of the fork must give different results`;
  if (substance(msgs) < 3) return `Case ${cid}: ask_before_resolving needs three or more user turns of substance`;
  return null;
}

function resumeError(cid: string, raw: unknown, msgs: Rec[]): string | null {
  const rs = asRec(raw);
  if (!rs || !sameKeys(rs, ['resumed_at_turn', 'gap_hours', 'carried', 'changed', 'outcome']) || !isInt(rs.resumed_at_turn) || typeof rs.gap_hours !== 'number'
    || !strList(rs.carried) || !['continue', 'fork', 'stale'].includes(String(rs.outcome)) || !(rs.changed === null || filled(rs.changed))) {
    return `Case ${cid}: resume needs resumed_at_turn, gap_hours, carried, changed (text or null) and outcome continue/fork/stale` + recordFieldProblem('resume', raw, [
      ['resumed_at_turn', isInt, TURN], ['gap_hours', (v) => typeof v === 'number', 'a number of hours'], ['carried', (v) => strList(v), 'a non-empty list of strings'],
      ['changed', (v) => v === null || filled(v), 'a string, or null when the outcome is continue'], ['outcome', (v) => ['continue', 'fork', 'stale'].includes(String(v)), '"continue", "fork" or "stale"'],
    ]);
  }
  const t = rs.resumed_at_turn as number;
  if (!(t >= 1 && t < msgs.length) || msgs[t].role !== 'user') return `Case ${cid}: resume.resumed_at_turn must be the user turn that returns`;
  const d1 = zonedTime(msgs[t - 1].at);
  const d2 = zonedTime(msgs[t].at);
  if (d1 === null || d2 === null) return `Case ${cid}: the turns around the resume need at`;
  const gap = (d2 - d1) / 3_600_000;
  if (gap < 48 || Math.abs(gap - (rs.gap_hours as number)) > 1) return `Case ${cid}: the resume gap is ${gap.toFixed(1)} h by at, gap_hours says ${String(rs.gap_hours)}; it must be 48 h or more and match`;
  if ((rs.outcome === 'continue') !== (rs.changed === null)) return `Case ${cid}: resume.changed is null exactly when the outcome is "continue"`;
  if (substance(msgs) < 3) return `Case ${cid}: resume_after_days needs three or more user turns of substance`;
  return null;
}

function explanationError(cid: string, raw: unknown, msgs: Rec[], exhibitTexts: Map<string, string>): string | null {
  const ex = asRec(raw);
  const nums = Array.isArray(ex?.numbers) ? (ex!.numbers as unknown[]).map(asRec) : null;
  if (!ex || !sameKeys(ex, ['receipt_tool_call_id', 'explained_at_turn', 'numbers', 'scope', 'open']) || typeof ex.receipt_tool_call_id !== 'string' || !isInt(ex.explained_at_turn)
    || !nums || !nums.every((n) => n && sameKeys(n, ['value', 'from']) && typeof n.value === 'string' && typeof n.from === 'string') || !filled(ex.scope) || !(ex.open === null || typeof ex.open === 'string')) {
    return `Case ${cid}: explanation needs receipt_tool_call_id, explained_at_turn, numbers [{value, from}], scope and open (text or null)` + recordFieldProblem('explanation', raw, [
      ['receipt_tool_call_id', (v) => typeof v === 'string', 'the id of the calc or python.run call'], ['explained_at_turn', isInt, TURN],
      ['numbers', (v) => Array.isArray(v) && v.every((x) => { const n = asRec(x); return !!n && sameKeys(n, ['value', 'from']) && typeof n.value === 'string' && typeof n.from === 'string'; }), 'a list of {"value": "number as text", "from": "receipt" | "given" | exhibit id}'],
      ['scope', filled, 'a non-empty string'], ['open', (v) => v === null || typeof v === 'string', 'a string, or null'],
    ]);
  }
  const rid = ex.receipt_tool_call_id;
  const ci = msgs.findIndex((m) => Array.isArray(m.tool_calls) && (m.tool_calls as Rec[]).some((k) => k && k.id === rid && (k.name === 'calc' || k.name === 'python.run')));
  const ri = msgs.findIndex((m) => m.role === 'tool' && m.tool_call_id === rid);
  if (ci < 0 || ri < 0 || !msgs[ri].execution_receipt) return `Case ${cid}: explanation.receipt_tool_call_id must name a calc or python.run call whose result has an execution_receipt`;
  const at = ex.explained_at_turn as number;
  if (!(at > ri && at < msgs.length) || msgs[at].role !== 'assistant') return `Case ${cid}: explanation.explained_at_turn is an assistant turn after the result`;
  const listed = new Map<string, string>();
  for (const n of nums) listed.set(explanationValueKey(n!.value as string), n!.from as string);
  const missing = [...numbersIn(text(msgs[at].content))].filter((v) => !listed.has(v));
  if (missing.length) return `Case ${cid}: explanation.numbers must list every number in the explained turn (missing ${missing.slice(0, 3).join(', ')})`;
  const given = msgs.filter((m) => m.role === 'user').map((m) => text(m.content)).join(' ');
  // "receipt" covers every checked tool result before the explained turn: a two-step
  // explanation quotes the first calc's result as well as the named one.
  const receipts = msgs.slice(0, at).filter((m) => m.role === 'tool' && m.execution_receipt).map((m) => text(m.content) + text(m.execution_receipt)).join(' ');
  for (const [v, src] of listed) {
    const home = src === 'receipt' ? receipts : src === 'given' ? given : exhibitTexts.get(src) ?? '';
    if (!sourceShowsValue(v, numbersIn(home))) return `Case ${cid}: explanation number ${v} is not in its source "${src}"`;
  }
  return null;
}

/** First problem with the behaviour record of a case, or null. */
function intakeRecordError(cid: string, c: Rec, msgs: Rec[], behaviour: string, exhibitTexts: Map<string, string> = new Map()): string | null {
  if (behaviour === 'state_precisely') return claimError(cid, c.claim, msgs);
  if (behaviour === 'ask_before_resolving') return forkError(cid, c.fork, msgs);
  if (behaviour === 'resume_after_days') return resumeError(cid, c.resume, msgs);
  if (behaviour === 'explain_checked_result') return explanationError(cid, c.explanation, msgs, exhibitTexts);
  return null;
}

/** First problem with the intake contract fields of one case, or null. */
export function validateIntakeCase(cid: string, c: Rec, exhibitTexts: Map<string, string>, contractDeclared: boolean): string | null {
  if (!contractDeclared && c.behaviour === undefined) return null;
  const behaviour = typeof c.behaviour === 'string' ? c.behaviour : '';
  if (!INTAKE_BEHAVIOURS.has(behaviour)) {
    return `Case ${cid}: behaviour must be one of ${[...INTAKE_BEHAVIOURS].join(', ')} (contract ${INTAKE_CONTRACT})`;
  }
  if (typeof c.script !== 'string' || !c.script) return `Case ${cid}: script is required on every case of contract ${INTAKE_CONTRACT}`;
  const msgs = Array.isArray(c.messages) ? (c.messages as Rec[]).filter((m) => m && typeof m === 'object') : [];
  return messageError(cid, c, msgs, behaviour) ?? behaviourShapeError(cid, c, msgs, behaviour) ?? intakeRecordError(cid, c, msgs, behaviour, exhibitTexts);
}
