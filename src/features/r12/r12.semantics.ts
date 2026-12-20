import type { CaseMetaSummary } from './r12.grounding';

const TRIVIAL_CALC_RE = /^\s*[\d০-৯]{1,3}\s*[+\-*/]\s*[\d০-৯]{1,3}\s*$/;
const CORRECTION_CUE_RE =
  /\b(?:actually|wait|correction|instead|not\s+that|wrong\s+one|ignore\s+my\s+earlier|change\s+(?:it|that|this)\s+to|switch\s+to)\b|আসলে|সংশোধন|ভুল\s*বলেছি|ভুল\s*হয়েছে|বদলে|পরিবর্তে|না[,\s]+(?:ওটা|এটা)\s*(?:নয়|না)/i;
const ASK_SLIDES_RE =
  /\b(?:create|make|build|prepare|draft|design|write|generate|format|outline|produce|turn\s+(?:it|this)\s+into|present(?:\s+(?:it|this))?\s+as|give\s+me)\s+(?:a\s+|an\s+|the\s+|short\s+|concise\s+|clear\s+)?(?:presentation|slide\s*deck|slides)\b|\b(?:as\s+a\s+presentation|as\s+slides|in\s+slides|slide-by-slide|slide\s+deck\s+outline)\b|প্রেজেন্টেশন\s*(?:আকারে|বানা|তৈরি|লিখ|দাও|দিন|কর)|স্লাইড\s*(?:আকারে|বান|তৈরি|দাও|দিন|কর)/i;
const ASK_TABLE_RE =
  /\b(?:markdown\s+table|comparison\s+table|as\s+a\s+table|in\s+a\s+table)\b|টেবিল\s*আকারে|সারণি\s*আকারে/i;
const ASK_ONE_SENTENCE_RE =
  /\b(?:in\s+one\s+sentence|single\s+sentence|one-sentence)\b|এক\s*বাক্যে/i;
const ASK_BULLETS_RE =
  /\b(?:bullet\s*points|bulleted\s+list)\b|বুলেট\s*পয়েন্টে|বুলেট\s*তালিকা/i;
const SLIDE_HEADING_RE =
  /(?:^|\n)\s*(?:#{1,6}\s*)?(?:[\d০-৯]+[.)]\s+|[-*•]\s+)?(?:\[\s*|\*{1,2})?(?:Slide|স্লাইড)\s*[-#:.]?\s*[\d০-৯]+/gi;
const LIST_ITEM_RE = /(?:^|\n)\s*(?:[-*•]|[\d০-৯]+[.)])\s+\S/g;

function normalizeBanglaDigits(raw: string): string {
  return raw.replace(/[০-৯]/g, (ch) => String(ch.charCodeAt(0) - 0x09e6));
}

function extractLinkTokens(text: string): Set<string> {
  const tokens = new Set<string>();
  for (const m of text.matchAll(/https?:\/\/[^\s"'<>()]+|[A-Za-z0-9_.-]{3,}|\d{2,}/g)) {
    tokens.add(m[0].toLowerCase());
  }
  for (const m of text.matchAll(/[\d০-৯]+/g)) {
    const rawNum = m[0];
    tokens.add(rawNum);
    tokens.add(normalizeBanglaDigits(rawNum));
  }
  return tokens;
}

/** Validates deep dependent chains (>=3 calls, causal link or error recovery, no trivial calc-only). */
export function validateDependentToolChain(
  cid: string,
  task: string,
  messages: Record<string, unknown>[]
): string | null {
  if (task !== 'tools.chain') return null;

  const calls: Array<{ id: string; name: string; args: Record<string, unknown> }> = [];
  const resultsById = new Map<string, string>();
  const orderedEvents: Array<{ id: string; name: string; argsText: string; result: string }> = [];

  for (const m of messages) {
    if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
      for (const tc of m.tool_calls as Record<string, unknown>[]) {
        const call = {
          id: String(tc.id || ''),
          name: String(tc.name || ''),
          args: (tc.arguments && typeof tc.arguments === 'object' ? tc.arguments : {}) as Record<string, unknown>,
        };
        calls.push(call);
      }
    } else if (m.role === 'tool') {
      const id = String(m.tool_call_id || '').trim();
      const out = typeof m.content === 'string' ? m.content : '';
      resultsById.set(id, out);
    }
  }

  if (calls.length < 3) {
    return `Case ${cid}: tools.chain requires >=3 meaningful dependent tool calls (got ${calls.length})`;
  }
  const uniqueSignatures = new Set(calls.map((c) => `${c.name}:${JSON.stringify(c.args)}`));
  if (uniqueSignatures.size < 2) {
    return `Case ${cid}: tools.chain cannot repeat identical tool+args to pad call count`;
  }

  for (const c of calls) {
    orderedEvents.push({
      id: c.id,
      name: c.name,
      argsText: JSON.stringify(c.args),
      result: resultsById.get(c.id) || '',
    });
  }

  let priorTokens = new Set<string>();
  let hasErrorRetry = false;
  let hasCausalLink = false;
  const seenPriorError = { value: false };

  for (let i = 0; i < orderedEvents.length; i++) {
    const ev = orderedEvents[i];
    if (ev.name === 'calc') {
      const expr = String(calls[i].args.expression || '');
      if (TRIVIAL_CALC_RE.test(expr)) {
        const nums = Array.from(expr.matchAll(/[\d০-৯]+/g)).flatMap((m) => [
          m[0],
          normalizeBanglaDigits(m[0]),
        ]);
        if (!nums.some((n) => priorTokens.has(n))) {
          return `Case ${cid}: tools.chain trivial standalone calc("${expr}") is not allowed`;
        }
      }
    }
    if (i > 0) {
      if (seenPriorError.value) {
        hasErrorRetry = true;
      }
      const argToks = extractLinkTokens(ev.argsText);
      for (const t of argToks) {
        if (priorTokens.has(t)) {
          hasCausalLink = true;
          break;
        }
      }
    }
    if (/(?:error|timeout|failed|exception|not found|unavailable)/i.test(ev.result)) {
      seenPriorError.value = true;
    }
    for (const t of extractLinkTokens(ev.result)) {
      priorTokens.add(t);
    }
  }

  if (!hasCausalLink && !hasErrorRetry && uniqueSignatures.size < 3) {
    return `Case ${cid}: tools.chain steps lack observable dependency on prior tool outputs or failure recovery`;
  }
  return null;
}

/** Enforces approach <-> behavior alignment and explicit user presentation format requests. */
export function validateApproachAndPresentation(
  cid: string,
  c: Record<string, unknown>,
  lastAssistantText: string,
  exhibitTexts?: Map<string, string>
): string | null {
  const approach = String(c.approach || '').trim();
  const skill = String(c.skill || '').trim();
  const task = String(c.task || '').trim();
  const messages = Array.isArray(c.messages) ? (c.messages as Record<string, unknown>[]) : [];

  const usedTools = new Set<string>();
  let userTurnCount = 0;
  let lastUserPrompt = '';
  for (const m of messages) {
    if (m.role === 'user') {
      userTurnCount += 1;
      if (typeof m.content === 'string' && m.content.trim()) lastUserPrompt = m.content;
    }
    if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
      for (const tc of m.tool_calls as Record<string, unknown>[]) {
        if (typeof tc.name === 'string') usedTools.add(tc.name);
      }
    }
  }

  if (approach === 'python.compute' && !usedTools.has('python.run') && !usedTools.has('calc')) {
    return `Case ${cid}: approach "python.compute" requires python.run or calc tool call`;
  }
  if (
    approach === 'fetch_and_cite' &&
    !usedTools.has('web.search') &&
    !usedTools.has('web.fetch') &&
    !usedTools.has('doc.read') &&
    !usedTools.has('repo.search') &&
    !usedTools.has('file.read') &&
    (!Array.isArray(c.citations) || c.citations.length === 0)
  ) {
    return `Case ${cid}: approach "fetch_and_cite" requires retrieval tool or grounded citations`;
  }
  if (approach === 'create_presentation' && skill !== 'presentation') {
    return `Case ${cid}: approach "create_presentation" must pair with skill "presentation"`;
  }
  if (approach === 'create_report' && task !== 'documents.create') {
    return `Case ${cid}: approach "create_report" must pair with task "documents.create"`;
  }
  if (approach === 'explain_stepwise' && skill !== 'explanation') {
    return `Case ${cid}: approach "explain_stepwise" must pair with skill "explanation"`;
  }
  if (approach === 'abstain' && task !== 'abstain') {
    return `Case ${cid}: approach "abstain" must pair with task "abstain"`;
  }
  if (approach === 'clarify_first' && userTurnCount < 2) {
    return `Case ${cid}: approach "clarify_first" requires >=2 user turns`;
  }

  if (ASK_SLIDES_RE.test(lastUserPrompt)) {
    const slides = Array.isArray(c.slides) ? c.slides : null;
    const allAsst = messages
      .filter((m) => m.role === 'assistant' && typeof m.content === 'string')
      .map((m) => String(m.content))
      .join('\n');
    const exBlob = exhibitTexts ? Array.from(exhibitTexts.values()).join('\n') : '';
    const slideCorpus = `${String(c.answer ?? '')}\n${allAsst}\n${lastAssistantText}\n${exBlob}`;
    const count = slides ? slides.length : Array.from(slideCorpus.matchAll(SLIDE_HEADING_RE)).length;
    if (count < 3) {
      return `Case ${cid}: user explicitly asked for slides/presentation but output lacks >=3 slides`;
    }
  }
  if (ASK_TABLE_RE.test(lastUserPrompt) && skill !== 'presentation' && task !== 'abstain' && approach !== 'abstain') {
    const tableCorpus =
      `${lastAssistantText}\n${typeof c.answer === 'string' ? c.answer : ''}` +
      (task === 'documents.create' && exhibitTexts ? `\n${Array.from(exhibitTexts.values()).join('\n')}` : '');
    if (!tableCorpus.includes('|')) {
      return `Case ${cid}: user explicitly requested a table format but assistant output has no table`;
    }
  }
  if (ASK_BULLETS_RE.test(lastUserPrompt) && Array.from(lastAssistantText.matchAll(LIST_ITEM_RE)).length < 2) {
    return `Case ${cid}: user explicitly requested bullet points but output has <2 list items`;
  }
  if (ASK_ONE_SENTENCE_RE.test(lastUserPrompt) && lastAssistantText.trim().length > 450) {
    return `Case ${cid}: user requested a single sentence response but output exceeds 450 chars`;
  }

  return null;
}

export interface CaseSemanticSignals {
  approach: string;
  hasHonouredCorrection: boolean;
  hasTextExhibits: boolean;
  isBanglaGrounded: boolean;
}

/** Collects per-case user-correction follow-through and Bangla exhibit grounding signals. */
export function inspectCaseSemanticSignals(
  c: Record<string, unknown>,
  exhibitTexts: Map<string, string>,
  lastAssistantText: string
): CaseSemanticSignals {
  const approach = String(c.approach || '').trim();
  const messages = Array.isArray(c.messages) ? (c.messages as Record<string, unknown>[]) : [];

  let seenAssistant = false;
  let preCorrectionAssistant = '';
  let sawCorrectionUser = false;
  let postCorrectionReply = '';

  for (const m of messages) {
    const content = typeof m.content === 'string' ? m.content.trim() : '';
    if (m.role === 'assistant' && content) {
      seenAssistant = true;
      if (!sawCorrectionUser) {
        preCorrectionAssistant = content;
      } else {
        postCorrectionReply = content;
      }
    } else if (m.role === 'user' && seenAssistant && CORRECTION_CUE_RE.test(content)) {
      sawCorrectionUser = true;
      postCorrectionReply = '';
    }
  }

  const finalAsst = postCorrectionReply || lastAssistantText.trim();
  const hasHonouredCorrection =
    sawCorrectionUser && finalAsst.length >= 25 && finalAsst !== preCorrectionAssistant;

  let bnChars = 0;
  let latinChars = 0;
  for (const txt of exhibitTexts.values()) {
    bnChars += (txt.match(/[\u0980-\u09FF]/g) || []).length;
    latinChars += (txt.match(/[A-Za-z]/g) || []).length;
  }
  const hasTextExhibits = exhibitTexts.size > 0 && bnChars + latinChars > 0;
  const isBanglaGrounded =
    !hasTextExhibits || bnChars >= 25 || (bnChars + latinChars > 0 && bnChars / (bnChars + latinChars) >= 0.4);

  return { approach, hasHonouredCorrection, hasTextExhibits, isBanglaGrounded };
}

/** Validates batch-level approach diversity, correction honouring, bn exhibit grounding, and eval diversity. */
export function validateBatchSemanticQuality(
  cases: Record<string, unknown>[],
  metas: CaseMetaSummary[],
  signals: CaseSemanticSignals[],
  targetMixTag?: string
): string | null {
  const n = cases.length;
  const splits = new Set(metas.map((m) => m.split));
  const distinctSkills = new Set(metas.map((m) => m.skill).filter(Boolean));
  if (splits.size >= 1 && [...splits].every((sp) => sp === 'evaluation' || sp === 'sealed') && distinctSkills.size <= 2) {
    if (n >= 10) {
      const langs = new Set(cases.map((c) => String(c.language || '')));
      const diffs = new Set(cases.map((c) => Number(c.difficulty || 0)));
      if (langs.size < 2 && diffs.size < 2) {
        return 'Evaluation panel zip (>=10 cases) must span >=2 languages or >=2 difficulty levels';
      }
    }
    return null;
  }
  if (n < 10) return null;
  const tag = String(targetMixTag || '').trim().toLowerCase();
  const isWave2 = tag.startsWith('wave2_');

  const distinctApproaches = new Set(signals.map((s) => s.approach).filter(Boolean));
  if (isWave2) {
    if ((tag === 'wave2_bangla_3turn' || tag === 'wave2_human_bangla_supply') && distinctApproaches.size < 2) {
      return `Wave 2 supply approach diversity too low (${distinctApproaches.size}); combine clarify_first, abstain, and grounded answer approaches`;
    }
  } else {
    if (distinctApproaches.size < 4) {
      return `Adaptive approach diversity too low (${distinctApproaches.size}); require >=4 distinct approaches per batch`;
    }

    const correctionCount = signals.filter((s) => s.hasHonouredCorrection).length;
    if (correctionCount < 1) {
      return 'Batch must include >=1 multi-turn case where user corrects/refines assistant mid-conversation and final reply honours it';
    }
  }

  let bnWithEx = 0;
  let bnGrounded = 0;
  for (let i = 0; i < cases.length; i++) {
    if (cases[i].language === 'bn' && signals[i]?.hasTextExhibits) {
      bnWithEx += 1;
      if (signals[i].isBanglaGrounded) bnGrounded += 1;
    }
  }
  if (bnWithEx >= 2 && bnGrounded / bnWithEx < 0.65) {
    return `Bangla grounding regression: only ${bnGrounded}/${bnWithEx} bn cases have Bangla exhibits (require >=65%)`;
  }

  return null;
}
