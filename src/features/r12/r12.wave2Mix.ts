import type { CaseMetaSummary } from './r12.grounding';

const STANDARD_TOOLS = new Set(['web.search', 'web.fetch', 'doc.read', 'python.run', 'calc', 'search', 'read']);

/** Returns trimmed character length of the final non-empty assistant turn. */
export function finalAssistantLength(c: Record<string, unknown>): number {
  const msgs = Array.isArray(c.messages) ? (c.messages as Record<string, unknown>[]) : [];
  for (let i = msgs.length - 1; i >= 0; i -= 1) {
    if (msgs[i]?.role === 'assistant' && typeof msgs[i]?.content === 'string') {
      return String(msgs[i].content).trim().length;
    }
  }
  return 0;
}

/** Counts user messages in a conversation. */
export function countUserTurns(c: Record<string, unknown>): number {
  const msgs = Array.isArray(c.messages) ? (c.messages as Record<string, unknown>[]) : [];
  return msgs.filter((m) => m?.role === 'user').length;
}

/** Normalizes task/answer keys for exact primary duplicate detection. */
export function normalizeDupKey(val: unknown): string {
  // An object answer is compared by its contents; String() would call every one "[object Object]".
  const text = val && typeof val === 'object' ? JSON.stringify(val) : String(val ?? '');
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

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

/** Validates R12.3 Wave 2 human Bangla / unfamiliar-tool supply batches (`target_mix_tag` starting with `wave2_`). */
export function validateWave2BatchMix(
  cases: Record<string, unknown>[],
  metas: CaseMetaSummary[],
  stats: { assistantChars: number; toolChars: number; targetMixTag: string; declaredTools?: Set<string> }
): string | null {
  const n = cases.length;
  const tag = stats.targetMixTag.trim().toLowerCase();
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
  const tag = String(stats.targetMixTag || '').trim();
  if (tag.toLowerCase().startsWith('wave2_')) {
    const uniErr = checkUniversalQuality();
    if (uniErr) return uniErr;
    return validateWave2BatchMix(cases, metas, {
      assistantChars: stats.assistantChars,
      toolChars: stats.toolChars,
      targetMixTag: tag,
      declaredTools: stats.declaredTools,
    });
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
