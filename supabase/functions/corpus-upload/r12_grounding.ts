import { validateIntakeCase } from './r12_intake_contract.ts';
import { validateNoteFields } from './r12_note_fields.ts';
import { validateOwnCheck } from './r12_own_check.ts';
import { validateQuoteSources } from './r12_quote_sources.ts';
import { validateSealedCase } from './r12_sealed.ts';
import { validateTextHygiene } from './r12_text_hygiene.ts';

const SAFE_META_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{1,127}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/;
export const PLACEHOLDER_RIGHTS_RE = /^(?:pending\s*review|pending|unknown|tbd|todo|none|n\/a)$/i;
const SOFTWARE_DRIFT_RE =
  /\b(?:compiler|lexer|tokenizer|parser\s+combinator|bytecode\s+vm|virtual\s+machine|task\s+scheduler|schema\s+migrator|kv\s+store|raft\s+consensus|mini[-\s]+interpreter)\b/i;
const SLIDE_HEADING_RE = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:[\d০-৯]+[.)]\s+|[-*•]\s+)?(?:\[\s*|\*{1,2})?(?:Slide|স্লাইড)\s*[-#:.]?\s*[\d০-৯]+/gi;
const EXPLANATION_STEP_RE =
  /(?:^|\n)\s*(?:[-*•]\s*)?(?:#{1,6}\s*)?(?:\*{1,2})?(?:(?:Step|ধাপ|Phase|পর্ব)\s*[-#:.]?\s*[\d০-৯]+|[\d০-৯]+[.):]\s+\S|(?:প্রথম|দ্বিতীয়|দ্বিতীয়|তৃতীয়|তৃতীয়|চতুর্থ|পঞ্চম|১ম|২য়|২য়|৩য়|৩য়)\s+(?:ধাপ|পর্ব|স্তর|উপায়|উপায়ে))/gi;

const VALID_SPLITS = new Set(['train', 'evaluation', 'sealed']);
const VALID_SKILLS = new Set([
  'report',
  'presentation',
  'explanation',
  'research',
  'math_python',
  'discovery',
  'tools_chain',
  'multiturn',
  'structured_output',
  'abstain',
  'safety_injection',
  'coding_assist',
]);
const VALID_APPROACHES = new Set([
  'direct_answer',
  'fetch_and_cite',
  'python.compute',
  'clarify_first',
  'abstain',
  'create_report',
  'create_presentation',
  'explain_stepwise',
]);
const VALID_REVIEW_VERDICTS = new Set(['approved', 'needs_fix', 'needs_revision', 'rejected']);
const PLACEHOLDER_TOOL_NAME_RE = /^(?:developed\s+by\s+craftly|craftly'?s?\s+development\s+team)/i;
const VALID_FACT_STATUSES = new Set(['in_force', 'superseded', 'disputed', 'void', 'requested', 'pending']);
const VALID_HYP_STATUSES = new Set([
  'proposed',
  'tested',
  'refuted',
  'supported',
  'supported_within_scope',
  'unresolved',
]);
const VALID_OBL_STATES = new Set(['open', 'delivered', 'held', 'out_of_scope']);

interface SpanIndexEntry {
  text: string;
  chars: string[] | null;
}

const SURROGATE_PAIR_RE = /[\uD800-\uDFFF]/;

const REVIEW_EXAMPLE = '"review": {"reviewer": "<who checked it>", "date": "YYYY-MM-DD", "verdict": "approved"}';

/** One message per review defect, worded like static-suite/r12_grounding.py, so the contributor knows which field to fix. */
function reviewRecordError(cid: string, raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return `Case ${cid}: human review object is missing; run corpus_check.py finish, which writes it, or after a person checks the case add ${REVIEW_EXAMPLE}`;
  }
  const rev = raw as Record<string, unknown>;
  if (typeof rev.reviewer !== 'string' || !rev.reviewer.trim()) {
    return `Case ${cid}: review.reviewer is required (the ID of the person who checked the case)`;
  }
  const date = String(rev.date ?? '').trim();
  if (!ISO_DATE_RE.test(date)) {
    return `Case ${cid}: review.date must be YYYY-MM-DD in English digits (0-9), got "${date.slice(0, 40)}"`;
  }
  const verdict = String(rev.verdict ?? '').trim();
  if (!VALID_REVIEW_VERDICTS.has(verdict)) {
    return `Case ${cid}: review.verdict must be approved | needs_fix | needs_revision | rejected, got "${verdict.slice(0, 40)}"`;
  }
  if (verdict !== 'approved') {
    return `Case ${cid}: review.verdict is "${verdict}"; only approved cases may be uploaded (fix it or hold it back)`;
  }
  return null;
}

function checkUtf8OffsetSpan(
  cid: string,
  label: string,
  item: Record<string, unknown>,
  exhibitSpans: Map<string, SpanIndexEntry>
): string | null {
  const exId = typeof item.exhibit_id === 'string' ? item.exhibit_id.trim() : '';
  const quote = item.quote;
  const cs = item.char_start;
  const ce = item.char_end;
  const entry = exhibitSpans.get(exId);
  if (!entry) return `Case ${cid}: ${label} references unknown exhibit_id "${exId}"`;
  if (typeof quote !== 'string' || !quote) return `Case ${cid}: ${label} requires non-empty quote string`;
  if (
    typeof cs !== 'number' ||
    !Number.isInteger(cs) ||
    typeof ce !== 'number' ||
    !Number.isInteger(ce) ||
    cs < 0 ||
    ce <= cs
  ) {
    return `Case ${cid}: ${label} requires integer char_start/char_end (0 <= start < end)`;
  }
  const len = entry.chars ? entry.chars.length : entry.text.length;
  if (ce > len) return `Case ${cid}: ${label} char_end (${ce}) exceeds exhibit length (${len})`;
  const sliced = entry.chars ? entry.chars.slice(cs, ce).join('') : entry.text.slice(cs, ce);
  if (sliced !== quote) {
    return `Case ${cid}: ${label} exhibit[${cs}:${ce}] does not match quote verbatim`;
  }
  return null;
}

export interface CaseMetaSummary {
  familyId: string;
  templateId: string;
  split: string;
  skill: string;
  hasGrounding: boolean;
}

/** Validates grounding ledger, exact character offsets, provenance, and course-correction metadata. */
export function validateCaseGroundingAndMeta(
  cid: string,
  c: Record<string, unknown>,
  exhibitTexts: Map<string, string>,
  lastAssistantText: string,
  intakeContractDeclared = false,
  /** When the rules apply: the upload time for a later re-screen, otherwise now. */
  rulesAt: number = Date.now()
): { error: string | null; meta?: CaseMetaSummary } {
  for (const key of ['passages', 'facts', 'claims', 'conflicts', 'hypotheses', 'obligations']) {
    if (!Array.isArray(c[key])) return { error: `Case ${cid}: '${key}' must be an array (Evidence Grounding Layer)` };
  }
  const exCodePoints = new Map<string, SpanIndexEntry>();
  for (const [exId, txt] of exhibitTexts.entries()) {
    exCodePoints.set(exId, {
      text: txt,
      chars: SURROGATE_PAIR_RE.test(txt) ? Array.from(txt) : null,
    });
  }

  const passages = c.passages as Record<string, unknown>[];
  const passageIds = new Set<string>();
  for (let i = 0; i < passages.length; i++) {
    const p = passages[i];
    if (!p || typeof p !== 'object') return { error: `Case ${cid}: passages[${i}] must be an object` };
    const pid = typeof p.passage_id === 'string' ? p.passage_id.trim() : '';
    if (!SAFE_META_ID_RE.test(pid)) return { error: `Case ${cid}: passages[${i}] missing valid passage_id` };
    passageIds.add(pid);
    const err = checkUtf8OffsetSpan(cid, `passages[${i}]`, p, exCodePoints);
    if (err) return { error: err };
  }
  for (let i = 0; i < ((c.citations as Record<string, unknown>[]) || []).length; i++) {
    const err = checkUtf8OffsetSpan(cid, `citations[${i}]`, (c.citations as Record<string, unknown>[])[i], exCodePoints);
    if (err) return { error: err };
  }
  for (let i = 0; i < ((c.noise as Record<string, unknown>[]) || []).length; i++) {
    const n = (c.noise as Record<string, unknown>[])[i];
    const err = checkUtf8OffsetSpan(cid, `noise[${i}]`, n, exCodePoints);
    if (err) return { error: err };
  }
  if (exhibitTexts.size > 0 && passages.length === 0) {
    return { error: `Case ${cid}: cases with exhibits require >= 1 grounded entry in passages[]` };
  }

  const facts = c.facts as Record<string, unknown>[];
  const factIds = new Set<string>();
  for (let i = 0; i < facts.length; i++) {
    const f = facts[i];
    const fid = typeof f?.fact_id === 'string' ? f.fact_id.trim() : '';
    const pid = typeof f?.passage_id === 'string' ? f.passage_id.trim() : '';
    const st = typeof f?.status === 'string' ? f.status.trim() : '';
    if (!SAFE_META_ID_RE.test(fid) || typeof f?.statement !== 'string' || !f.statement.trim()) {
      return { error: `Case ${cid}: facts[${i}] requires fact_id and statement` };
    }
    if (pid && !passageIds.has(pid)) return { error: `Case ${cid}: facts[${i}] references unknown passage_id "${pid}"` };
    if (st && !VALID_FACT_STATUSES.has(st)) return { error: `Case ${cid}: facts[${i}] invalid status "${st}"` };
    factIds.add(fid);
  }

  const claims = c.claims as Record<string, unknown>[];
  if (facts.length > 0 && claims.length === 0) {
    return { error: `Case ${cid}: cases with facts[] require >= 1 linked entry in claims[]` };
  }
  for (let i = 0; i < claims.length; i++) {
    const cl = claims[i];
    const clid = typeof cl?.claim_id === 'string' ? cl.claim_id.trim() : '';
    const fids = cl?.fact_ids;
    if (!SAFE_META_ID_RE.test(clid) || typeof cl?.statement !== 'string' || !cl.statement.trim()) {
      return { error: `Case ${cid}: claims[${i}] requires claim_id and statement` };
    }
    if (!Array.isArray(fids) || fids.length === 0 || fids.some((x) => !factIds.has(String(x || '').trim()))) {
      return { error: `Case ${cid}: claims[${i}].fact_ids must reference valid facts[] IDs` };
    }
  }
  const conflicts = c.conflicts as Record<string, unknown>[];
  for (let i = 0; i < conflicts.length; i++) {
    const cf = conflicts[i];
    if (!cf || typeof cf !== 'object' || typeof cf.topic !== 'string' || !cf.topic.trim()) {
      return { error: `Case ${cid}: conflicts[${i}] must be an object with topic` };
    }
  }
  for (let i = 0; i < (c.hypotheses as Record<string, unknown>[]).length; i++) {
    const h = (c.hypotheses as Record<string, unknown>[])[i];
    const hs = typeof h?.status === 'string' ? h.status.trim() : '';
    if (typeof h?.statement !== 'string' || !h.statement.trim()) return { error: `Case ${cid}: hypotheses[${i}] requires statement` };
    if (hs && !VALID_HYP_STATUSES.has(hs)) return { error: `Case ${cid}: hypotheses[${i}] invalid status "${hs}"` };
  }
  const obligations = c.obligations as Record<string, unknown>[];
  if (obligations.length === 0) return { error: `Case ${cid}: obligations[] must contain at least one task obligation` };
  for (let i = 0; i < obligations.length; i++) {
    const o = obligations[i];
    if (typeof o?.slot !== 'string' || !o.slot.trim() || !VALID_OBL_STATES.has(String(o?.state || '').trim())) {
      return { error: `Case ${cid}: obligations[${i}] missing slot or invalid state` };
    }
  }

  const familyId = typeof c.family_id === 'string' ? c.family_id.trim() : '';
  const templateId = typeof c.template_id === 'string' ? c.template_id.trim() : '';
  const split = typeof c.split === 'string' ? c.split.trim() : '';
  const skill = typeof c.skill === 'string' ? c.skill.trim() : '';
  const rightsStatus = typeof c.rights_status === 'string' ? c.rights_status.trim() : '';
  const approach = typeof c.approach === 'string' ? c.approach.trim() : '';
  const approachWhy = typeof c.approach_why === 'string' ? c.approach_why.trim() : '';

  if (!SAFE_META_ID_RE.test(familyId)) return { error: `Case ${cid}: missing valid family_id` };
  if (!SAFE_META_ID_RE.test(templateId)) return { error: `Case ${cid}: missing valid template_id` };
  if (!VALID_SPLITS.has(split)) return { error: `Case ${cid}: split must be "train", "evaluation" or "sealed"` };
  if (!VALID_SKILLS.has(skill)) {
    return { error: `Case ${cid}: invalid or missing skill "${skill}" (use one of: ${[...VALID_SKILLS].join(', ')}; a web search case is "research")` };
  }
  if (!rightsStatus || PLACEHOLDER_RIGHTS_RE.test(rightsStatus)) {
    return { error: `Case ${cid}: rights_status must be filled (not empty/pending review)` };
  }
  if (!VALID_APPROACHES.has(approach) || approachWhy.length < 12) {
    return { error: `Case ${cid}: valid approach and >=12-char approach_why are required` };
  }
  const reviewError = reviewRecordError(cid, c.review);
  if (reviewError) return { error: reviewError };
  const noteFieldError = validateNoteFields(cid, c, exhibitTexts, rulesAt);
  if (noteFieldError) return { error: noteFieldError };
  const quoteSourceError = validateQuoteSources(cid, c);
  if (quoteSourceError) return { error: quoteSourceError };
  const sealedError = validateSealedCase(cid, c);
  if (sealedError) return { error: sealedError };
  const ownCheckError = validateOwnCheck(cid, c);
  if (ownCheckError) return { error: ownCheckError };
  const hygieneError = validateTextHygiene(cid, c, exhibitTexts, rulesAt);
  if (hygieneError) return { error: hygieneError };
  const intakeError = validateIntakeCase(cid, c, exhibitTexts, intakeContractDeclared);
  if (intakeError) return { error: intakeError };
  if (!Array.isArray(c.tools_used) || c.tools_used.length === 0) {
    return { error: `Case ${cid}: per-case tools_used array is required` };
  }
  for (const tEntry of c.tools_used as unknown[]) {
    const tName =
      typeof tEntry === 'string'
        ? tEntry.trim()
        : tEntry && typeof tEntry === 'object' && typeof (tEntry as Record<string, unknown>).name === 'string'
          ? String((tEntry as Record<string, unknown>).name).trim()
          : '';
    if (!tName || PLACEHOLDER_TOOL_NAME_RE.test(tName)) {
      return {
        error: `Case ${cid}: tools_used must name real drafting tool(s) (e.g. gemini-2.5-pro, claude-sonnet, human), not "${tName || 'empty'}"`,
      };
    }
  }

  const allAsstText = ((c.messages as Record<string, unknown>[]) || [])
    .filter((m) => m.role === 'assistant' && typeof m.content === 'string')
    .map((m) => String(m.content))
    .join('\n');
  const combined = `${String(c.answer ?? '')}\n${lastAssistantText}`;
  if (skill === 'presentation') {
    const slides = Array.isArray(c.slides) ? c.slides : null;
    const slideCorpus = `${combined}\n${allAsstText}\n${Array.from(exhibitTexts.values()).join('\n')}`;
    const count = slides ? slides.length : Array.from(slideCorpus.matchAll(SLIDE_HEADING_RE)).length;
    if (count < 3) return { error: `Case ${cid}: presentation skill requires >=3 ordered slides (Slide 1..N or slides[])` };
    if (slides) {
      for (let i = 0; i < slides.length; i++) {
        const s = slides[i] as Record<string, unknown>;
        if (!s || typeof s.title !== 'string' || !s.title.trim()) return { error: `Case ${cid}: slides[${i}] missing title` };
        if (Array.isArray(s.bullets) && s.bullets.length > 8) return { error: `Case ${cid}: slides[${i}] exceeds 8 bullets` };
      }
    }
  }
  if (skill === 'explanation') {
    const explanationCorpus =
      c.task === 'documents.create'
        ? `${combined}\n${allAsstText}\n${Array.from(exhibitTexts.values()).join('\n')}`
        : `${combined}\n${allAsstText}`;
    if (
      Array.from(explanationCorpus.matchAll(EXPLANATION_STEP_RE)).length < 2 &&
      lastAssistantText.trim().length < 160 &&
      allAsstText.trim().length < 240
    ) {
      return { error: `Case ${cid}: explanation skill requires clear step-by-step teaching structure` };
    }
  }
  if (c.task === 'code.write' || c.task === 'code.debug' || skill === 'coding_assist') {
    const userText = ((c.messages as Record<string, unknown>[]) || [])
      .filter((m) => m.role === 'user')
      .map((m) => String(m.content || ''))
      .join(' ');
    if (SOFTWARE_DRIFT_RE.test(userText)) {
      return { error: `Case ${cid}: software compiler/parser/scheduler/migrator project rejected` };
    }
  }

  return {
    error: null,
    meta: {
      familyId,
      templateId,
      split,
      skill,
      hasGrounding:
        (passages.length > 0 && facts.length > 0 && claims.length > 0) ||
        (exhibitTexts.size === 0 && obligations.length > 0),
    },
  };
}

function finalAssistantLength(c: Record<string, unknown>): number {
  const msgs = Array.isArray(c.messages) ? (c.messages as Record<string, unknown>[]) : [];
  for (let i = msgs.length - 1; i >= 0; i -= 1) {
    if (msgs[i]?.role === 'assistant' && typeof msgs[i]?.content === 'string') {
      return String(msgs[i].content).trim().length;
    }
  }
  return 0;
}

function countUserTurns(c: Record<string, unknown>): number {
  const msgs = Array.isArray(c.messages) ? (c.messages as Record<string, unknown>[]) : [];
  return msgs.filter((m) => m?.role === 'user').length;
}

function normalizeDupKey(val: unknown): string {
  // An object answer is compared by its contents; String() would call every one "[object Object]".
  const text = val && typeof val === 'object' ? JSON.stringify(val) : String(val ?? '');
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

const STANDARD_TOOLS = new Set(['web.search', 'web.fetch', 'doc.read', 'python.run', 'calc', 'search', 'read']);

function hasCustomOrSearchReadTool(c: Record<string, unknown>, declaredTools?: Set<string>): boolean {
  const msgs = Array.isArray(c.messages) ? (c.messages as Record<string, unknown>[]) : [];
  const called: string[] = [];
  for (const m of msgs) {
    if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
      for (const tc of m.tool_calls as Record<string, unknown>[]) {
        const name = String(tc?.name || '').trim();
        if (name) called.push(name);
      }
    }
  }
  if (called.some((n) => declaredTools?.has(n) || !STANDARD_TOOLS.has(n))) return true;
  const searchIdx = called.findIndex((n) => n === 'repo.search' || n === 'doc.search' || n === 'web.search' || n === 'search');
  const readIdx = called.findIndex((n, idx) => idx > searchIdx && (n === 'file.read' || n === 'doc.read' || n === 'read'));
  return searchIdx >= 0 && readIdx > searchIdx;
}

/** Enforces course-correction mix ratios and train/eval anti-leakage across a batch. */
export function validateBatchCourseMix(
  cases: Record<string, unknown>[],
  metas: CaseMetaSummary[],
  stats: {
    noiseCases: number;
    multiExhibit2Plus: number;
    assistantChars: number;
    toolChars: number;
    targetMixTag?: string;
    declaredTools?: Set<string>;
    /** Manifest declares contract r12.5-intake/1: the six behaviours replace the portfolio mix. */
    intakeContract?: boolean;
  }
): string | null {
  const n = cases.length;
  const splits = new Set(metas.map((m) => m.split));
  const famSplits = new Map<string, Set<string>>();
  const familyByCaseId = new Map<string, string>();
  for (let i = 0; i < metas.length; i += 1) {
    const m = metas[i];
    if (!famSplits.has(m.familyId)) famSplits.set(m.familyId, new Set());
    famSplits.get(m.familyId)!.add(m.split);
    const cid = String(cases[i]?.case_id || '');
    if (cid && m.familyId) familyByCaseId.set(cid, m.familyId);
  }
  for (const [fam, sp] of famSplits.entries()) {
    if (sp.size > 1) return `Train/evaluation leakage: family_id "${fam}" appears in both splits`;
  }
  for (let i = 0; i < cases.length; i += 1) {
    const c = cases[i];
    const cid = String(c?.case_id || `#${i + 1}`);
    const vOf = typeof c?.variant_of === 'string' ? c.variant_of.trim() : '';
    if (vOf) {
      const parentFam = familyByCaseId.get(vOf);
      if (parentFam && parentFam !== metas[i]?.familyId) {
        return `Case ${cid}: variant_of "${vOf}" belongs to family "${parentFam}" != "${metas[i]?.familyId}"`;
      }
    }
  }

  const checkUniversalQuality = (): string | null => {
    if (n < 10) return null;
    const seenPrimary = new Map<string, string>();
    for (const c of cases) {
      if (typeof c?.variant_of === 'string' && c.variant_of.trim()) continue;
      const ansNorm = normalizeDupKey(c?.answer);
      if (!ansNorm) continue;
      const dupKey = `${String(c?.task || '')}\0${ansNorm}`;
      const cid = String(c?.case_id || '');
      const prev = seenPrimary.get(dupKey);
      if (prev) return `Duplicate (task, answer) in batch: "${cid}" repeats "${prev}" (${String(c?.task || '')}) without variant_of`;
      seenPrimary.set(dupKey, cid);
    }
    const lens = cases.map(finalAssistantLength).sort((a, b) => a - b);
    const medianLen = lens[Math.floor(lens.length / 2)] ?? 0;
    if (medianLen < 75) {
      return `Final assistant replies too short (median ${medianLen} chars, require >=75 chars with full reasoning)`;
    }
    return null;
  };

  // The intake contract (20 Dec late note) asks only for its six behaviours, so the old task and
  // skill ratios do not apply; leakage, repeats and answer length still do.
  if (stats.intakeContract) return checkUniversalQuality();
  const distinctSkills = new Set(metas.map((m) => m.skill).filter(Boolean));
  if (splits.size >= 1 && [...splits].every((sp) => sp === 'evaluation' || sp === 'sealed') && distinctSkills.size <= 2) return checkUniversalQuality();
  if (n < 10) return null;
  const tag = String(stats.targetMixTag || '').trim().toLowerCase();
  if (tag.startsWith('wave2_')) {
    const uniErr = checkUniversalQuality();
    if (uniErr) return uniErr;
    const codingCount = cases.filter(
      (c, i) => c.task === 'code.write' || c.task === 'code.debug' || metas[i]?.skill === 'coding_assist'
    ).length;
    if (codingCount > Math.floor(n * 0.1)) {
      return `Coding drift: ${codingCount}/${n} cases exceed 10% cap (max ${Math.floor(n * 0.1)} code.write, code.debug or coding_assist cases; python.run inside reasoning.math does not count)`;
    }
    const tot = stats.assistantChars + stats.toolChars;
    if (tot > 0 && stats.assistantChars / tot < 0.28) {
      return `Assistant turn ratio too thin (${Math.round((stats.assistantChars / tot) * 100)}%); expand assistant reasoning (>=28%)`;
    }
    if (n >= 14) {
      const distinctFams = new Set(metas.map((m) => m.familyId).filter(Boolean));
      if (distinctFams.size >= n) {
        return `Family grouping required: ${distinctFams.size}/${n} distinct family_ids (group related scenarios & variants under shared family_id)`;
      }
    }
    if (tag.startsWith('wave2_bangla') || tag.startsWith('wave2_human_bangla')) {
      const bnCount = cases.filter((c) => c.language === 'bn').length;
      if (bnCount / n < 0.7) {
        return `Wave 2 Bangla floor: ${bnCount}/${n} cases are "bn" (require >=70% natural Bangla)`;
      }
      const mt2Count = cases.filter((c) => countUserTurns(c) >= 2).length;
      if (mt2Count / n < 0.5) {
        return `Wave 2 Multi-turn floor: ${mt2Count}/${n} cases have >=2 user turns (require >=50%)`;
      }
      if (tag === 'wave2_bangla_3turn' || tag === 'wave2_human_bangla_supply') {
        const mt3Count = cases.filter((c) => countUserTurns(c) >= 3).length;
        if (mt3Count / n < 0.5) {
          return `Wave 2 3-turn floor: ${mt3Count}/${n} cases have >=3 user turns (require >=50%)`;
        }
        const clarifyCount = cases.filter((c) => String(c?.approach || '') === 'clarify_first').length;
        const minClarify = Math.max(1, Math.round(n * 0.1));
        if (clarifyCount < minClarify) {
          return `Wave 2 Clarification floor: ${clarifyCount}/${n} clarify_first cases (require >=10%, min ${minClarify})`;
        }
        const declineCount = cases.filter(
          (c) => c?.task === 'abstain' || String(c?.approach || '') === 'abstain' || c?.task === 'safety.injection'
        ).length;
        const minDecline = Math.max(1, Math.round(n * 0.15));
        if (declineCount < minDecline) {
          return `Wave 2 Decline floor: ${declineCount}/${n} abstain/decline cases (require >=15%, min ${minDecline})`;
        }
      }
    }
    if (tag.startsWith('wave2_unfamiliar_tools') || tag.startsWith('wave2_tools')) {
      if (!stats.declaredTools || stats.declaredTools.size === 0) {
        return 'Wave 2 unfamiliar-tools batch requires declared custom_tools in manifest.json';
      }
      const toolUsedCases = cases.filter((c) => hasCustomOrSearchReadTool(c, stats.declaredTools)).length;
      if (toolUsedCases < Math.max(1, Math.ceil(n * 0.4))) {
        return `Wave 2 custom/search-read tool coverage too low (${toolUsedCases}/${n}, require >=40%)`;
      }
    }
    return null;
  }

  const codingCount = cases.filter(
    (c, i) => c.task === 'code.write' || c.task === 'code.debug' || metas[i]?.skill === 'coding_assist'
  ).length;
  if (codingCount > Math.floor(n * 0.1)) {
    return `Coding drift: ${codingCount}/${n} cases exceed 10% cap (max ${Math.floor(n * 0.1)} code.write, code.debug or coding_assist cases; python.run inside reasoning.math does not count)`;
  }
  const minMathDisc = Math.max(1, Math.round(n * 0.15));
  const mathCount = cases.filter((c) => c.task === 'reasoning.math').length;
  const discCount = cases.filter((c) => c.task === 'discovery.search').length;
  const presCount = metas.filter((m) => m.skill === 'presentation').length;
  const explCount = metas.filter((m) => m.skill === 'explanation').length;
  if (mathCount < minMathDisc || discCount < minMathDisc) {
    return `Batch must include >=15% reasoning.math (${mathCount}/${n}, need ${minMathDisc}) and >=15% discovery.search (${discCount}/${n}, need ${minMathDisc})`;
  }
  if (presCount < 1 || explCount < 1) {
    return `Batch must include >=1 "presentation" (${presCount}) and >=1 "explanation" (${explCount}) skill case`;
  }
  if (stats.noiseCases / n < 0.6) {
    return `Source judgement regression: noise in ${stats.noiseCases}/${n}, require >=60%`;
  }
  if (stats.multiExhibit2Plus / n < 0.6) {
    return `Source judgement regression: >=2 exhibits in ${stats.multiExhibit2Plus}/${n}, require >=60%`;
  }
  const tot = stats.assistantChars + stats.toolChars;
  if (tot > 0 && stats.assistantChars / tot < 0.28) {
    return `Assistant turn ratio too thin (${Math.round((stats.assistantChars / tot) * 100)}%); expand assistant reasoning (>=28%)`;
  }
  const uniErr = checkUniversalQuality();
  if (uniErr) return uniErr;

  if (n >= 14) {
    const distinctFams = new Set(metas.map((m) => m.familyId).filter(Boolean));
    if (distinctFams.size >= n) {
      return `Family grouping required: ${distinctFams.size}/${n} distinct family_ids (group related scenarios & variants under shared family_id)`;
    }
    const mtCount = cases.filter((c) => countUserTurns(c) >= 2).length;
    const minMt = Math.max(1, Math.ceil(n * 0.25));
    if (mtCount < minMt) {
      return `Multi-turn deficit: ${mtCount}/${n} cases have >=2 user turns (require >=25%, min ${minMt})`;
    }
    const clarifyCount = cases.filter((c) => String(c?.approach || '') === 'clarify_first').length;
    const minClarify = Math.max(1, Math.round(n * 0.03));
    if (clarifyCount < minClarify) {
      return `Clarifying-question deficit: ${clarifyCount}/${n} cases use approach "clarify_first" (require >=3%, min ${minClarify})`;
    }
    const abstainCount = cases.filter((c) => c?.task === 'abstain' || String(c?.approach || '') === 'abstain').length;
    const minAbstain = Math.max(1, Math.round(n * 0.03));
    if (abstainCount < minAbstain) {
      return `Justified-decline deficit: ${abstainCount}/${n} abstain cases (require >=3%, min ${minAbstain})`;
    }
  }
  return null;
}
