import {
  inspectCaseToolReasoning,
  validateBatchToolReasoning,
  validateCaseToolReasoning,
} from '../../lib/r12Reasoning';
import { validateRepoExecutionGrounding, type OrderedToolCallPair } from '../../lib/r12RepoGrounding';
import { extractNormalizedZipEntries } from '../../lib/zipContentInspect';
import { checkAntiRepetitionOpenSeedMonoculture } from './r12.antiRepetition';
import { validateCaseChecksCitationsAndHash } from './r12.checks';
import {
  type CaseMetaSummary,
  validateBatchCourseMix,
  validateCaseGroundingAndMeta,
} from './r12.grounding';
import {
  type CaseSemanticSignals,
  inspectCaseSemanticSignals,
  validateApproachAndPresentation,
  validateBatchSemanticQuality,
  validateDependentToolChain,
} from './r12.semantics';
import { validateCaseReceiptsDocReadAndNumbers } from './r12.receipts';
import {
  BENCHMARK_MARKERS_REGEX,
  R12_FORMAT_VERSION,
  R12_VALID_LANGUAGES,
  R12_VALID_ROLES,
  R12_VALID_TASKS,
  SAFE_ID_REGEX,
} from './r12.constants';
import { validateCaseExhibitsAndDiscovery } from './r12.exhibits';
import { validateCaseAstraAndLibrary, validateLibraryArchiveStore } from './r12.library';
import { validateR12ManifestAndLayout } from './r12.manifest';
import { checkPii } from './r12.textModel';
import { validateRepoEditDebugLoop, validateStandardToolCall } from './r12.toolModel';
import type { R12MutableCounters, R12ValidationResult } from './r12.types';

/** Validates an entire `r12.1-zip/1` archive buffer and returns aggregate quality metrics. */
export async function validateR12ArchiveBytes(
  raw: Uint8Array,
  options?: {
    requireToolReasoning?: boolean;
    requireRepoGrounding?: boolean;
    requireCourseCorrection?: boolean;
    preExtracted?: Map<string, Uint8Array> | null;
  }
): Promise<R12ValidationResult> {
  const requireToolReasoning = options?.requireToolReasoning ?? true;
  const requireRepoGrounding = options?.requireRepoGrounding ?? true;
  const requireCourseCorrection = options?.requireCourseCorrection ?? true;
  const fail = (defect: string): R12ValidationResult => ({
    valid: false,
    defects: [defect],
    batchId: null,
    caseIds: [],
    caseRawHashes: [],
    summary: null,
  });

  const extracted = options?.preExtracted ?? (await extractNormalizedZipEntries(raw, 64 << 20));
  if (!extracted || extracted.size === 0) {
    return fail('Invalid or corrupt .zip archive');
  }

  const rootCheck = await validateR12ManifestAndLayout(extracted, { requireCourseCorrection });
  if (rootCheck.error) return fail(rootCheck.error);
  const { batchId, targetMixTag, declaredTools, members, caseIds, parsedCases } = rootCheck;
  const libCheck = await validateLibraryArchiveStore(members);
  if (libCheck.error) return fail(libCheck.error);

  const counters: R12MutableCounters = {
    tasks: {},
    languages: {},
    difficulties: {},
    multiturn10Plus: 0,
    toolsChainCount: 0,
    toolsWithRecovery: 0,
    noiseCases: 0,
    noiseLateCorrection: 0,
    programTestCases: 0,
    longDocCases: 0,
    repoAgentCases: 0,
    repoGroundedCases: 0,
    frontier32kCases: 0,
    multiExhibitCases: 0,
    multiExhibit2PlusCases: 0,
    groundingCases: 0,
    receiptVerifiedCases: 0,
    presentationCases: 0,
    explanationCases: 0,
    assistantChars: 0,
    toolChars: 0,
    maxExhibitChars: 0,
    multiFileRepoCases: 0,
    maxRepoFiles: 0,
    openLicenseCases: 0,
    uniqueSystemPrompts: new Set<string>(),
    totalToolTurns: 0,
    reasonedToolTurns: 0,
    toolReasoningCases: 0,
  };
  let rubricCases = 0;
  const caseRawHashes: string[] = [];
  const openWebUrls: string[] = [];
  const caseMetas: CaseMetaSummary[] = [];
  const semanticSignals: CaseSemanticSignals[] = [];
  const uniqueFamilies = new Set<string>();
  const collectedDefects: string[] = [];
  const pushDefect = (msg: string) => {
    if (collectedDefects.length < 5 && !collectedDefects.includes(msg)) collectedDefects.push(msg);
  };

  for (const c of parsedCases) {
    const cid = String(c.case_id).trim();
    const task = typeof c.task === 'string' ? c.task.trim() : '';
    if (!R12_VALID_TASKS.has(task)) return fail(`Case ${cid}: invalid task "${task}"`);
    counters.tasks[task] = (counters.tasks[task] ?? 0) + 1;

    const language = typeof c.language === 'string' ? c.language.trim() : '';
    if (!R12_VALID_LANGUAGES.has(language)) return fail(`Case ${cid}: language must be "en", "bn", or "mixed"`);
    counters.languages[language] = (counters.languages[language] ?? 0) + 1;

    const difficulty = c.difficulty;
    if (typeof difficulty !== 'number' || !Number.isInteger(difficulty) || difficulty < 1 || difficulty > 5) {
      return fail(`Case ${cid}: difficulty must be an integer between 1 and 5`);
    }
    const dKey = String(difficulty);
    counters.difficulties[dKey] = (counters.difficulties[dKey] ?? 0) + 1;

    if (c.variant_of !== null && c.variant_of !== undefined) {
      if (typeof c.variant_of !== 'string' || !SAFE_ID_REGEX.test(c.variant_of.trim()) || c.variant_of.trim() === cid) {
        return fail(`Case ${cid}: variant_of must be null or another valid case_id`);
      }
    }
    if (!Array.isArray(c.messages) || c.messages.length === 0) {
      return fail(`Case ${cid}: messages must be a non-empty array`);
    }

    const proseSegments: string[] = [];
    let hasToolCall = false;
    let hasToolFailureMsg = false;
    let hasRepoAgentTool = false;
    const toolCallsById = new Map<string, { name: string; arguments: Record<string, unknown> }>();
    const toolResults: Array<{ id: string; content: string }> = [];
    const orderedCallEvents: Array<{ name: string; content: string }> = [];
    const orderedCallPairs: OrderedToolCallPair[] = [];
    let lastAssistantText = '';

    for (let mi = 0; mi < c.messages.length; mi++) {
      const m = c.messages[mi] as Record<string, unknown>;
      if (!m || typeof m !== 'object' || !R12_VALID_ROLES.has(String(m.role || ''))) {
        return fail(`Case ${cid}: invalid message role at index ${mi}`);
      }
      if (typeof m.content !== 'string' && !(m.role === 'assistant' && Array.isArray(m.tool_calls))) {
        return fail(`Case ${cid}: message ${mi} missing content string`);
      }
      if (typeof m.content === 'string') {
        const piiErr = checkPii(m.content, `Case ${cid} message[${mi}]`);
        if (piiErr) return fail(piiErr);
        if (BENCHMARK_MARKERS_REGEX.test(m.content)) return fail(`Case ${cid}: benchmark source reference forbidden`);
        if (m.role === 'user' || m.role === 'assistant') {
          proseSegments.push(m.content);
          if (m.role === 'assistant' && m.content.trim()) lastAssistantText = m.content;
        } else if (m.role === 'system' && m.content.trim()) {
          counters.uniqueSystemPrompts.add(m.content.trim().slice(0, 80));
        }
        if (m.role === 'tool' && /(error|failed|exception|timeout|retry|not found|not_found|blocked|unavailable)/i.test(m.content)) {
          hasToolFailureMsg = true;
        }
      }
      if (m.reasoning_content !== undefined && m.reasoning_content !== null) {
        if (typeof m.reasoning_content !== 'string') return fail(`Case ${cid}: message ${mi} reasoning_content must be a string`);
        const rcPiiErr = checkPii(m.reasoning_content, `Case ${cid} message[${mi}].reasoning_content`);
        if (rcPiiErr) return fail(rcPiiErr);
        if (BENCHMARK_MARKERS_REGEX.test(m.reasoning_content)) return fail(`Case ${cid}: benchmark source reference forbidden`);
        if (m.role === 'assistant') proseSegments.push(m.reasoning_content);
      }
      if (m.tool_calls !== undefined) {
        if (!Array.isArray(m.tool_calls)) return fail(`Case ${cid}: message ${mi} tool_calls must be an array`);
        for (const tc of m.tool_calls as Record<string, unknown>[]) {
          if (!tc || typeof tc !== 'object' || typeof tc.id !== 'string' || typeof tc.name !== 'string') {
            return fail(`Case ${cid}: invalid tool_call entry in message ${mi}`);
          }
          const toolErr = validateStandardToolCall(cid, tc.name, tc.arguments, declaredTools);
          if (toolErr) return fail(toolErr);
          toolCallsById.set(tc.id, { name: tc.name, arguments: tc.arguments as Record<string, unknown> });
          if (tc.name === 'repo.search' || tc.name === 'file.read' || tc.name === 'file.edit' || tc.name === 'shell.run') {
            hasRepoAgentTool = true;
          }
          hasToolCall = true;
        }
      }
      if (m.role === 'tool') {
        if (typeof m.tool_call_id !== 'string' || !m.tool_call_id.trim()) {
          return fail(`Case ${cid}: tool message ${mi} missing tool_call_id`);
        }
        if (typeof m.content === 'string') {
          toolResults.push({ id: m.tool_call_id.trim(), content: m.content });
          const matchedTc = toolCallsById.get(m.tool_call_id.trim());
          if (matchedTc) {
            orderedCallEvents.push({ name: matchedTc.name, content: m.content });
            orderedCallPairs.push({ name: matchedTc.name, arguments: matchedTc.arguments, resultContent: m.content });
          }
        }
      }
    }

    if (hasRepoAgentTool) counters.repoAgentCases += 1;
    const repoLoopErr = validateRepoEditDebugLoop(cid, task, orderedCallEvents);
    if (repoLoopErr) return fail(repoLoopErr);

    const repoGround = validateRepoExecutionGrounding(cid, task, orderedCallPairs, members);
    if (repoGround.isGrounded) counters.repoGroundedCases += 1;
    if (requireRepoGrounding && repoGround.error) return fail(repoGround.error);

    const caseReasoning = inspectCaseToolReasoning(c.messages);
    counters.totalToolTurns += caseReasoning.turnCount;
    counters.reasonedToolTurns += caseReasoning.reasonedTurnCount;
    if (caseReasoning.reasonedTurnCount > 0) counters.toolReasoningCases += 1;
    if (requireToolReasoning) {
      const reasoningErr = validateCaseToolReasoning(cid, task, caseReasoning);
      if (reasoningErr) return fail(reasoningErr);
    }

    const convTurns = c.messages.filter(
      (m) => (m as Record<string, unknown>).role === 'user' || (m as Record<string, unknown>).role === 'assistant'
    ).length;
    if (task === 'conversation.multiturn' && convTurns >= 10) counters.multiturn10Plus += 1;
    if (task === 'tools.chain') {
      if (!hasToolCall) return fail(`Case ${cid}: task "tools.chain" must include tool_calls`);
      counters.toolsChainCount += 1;
      if (hasToolFailureMsg) counters.toolsWithRecovery += 1;
    }

    const exRes = await validateCaseExhibitsAndDiscovery({
      cid,
      task,
      caseRecord: c,
      members,
      toolCallsById,
      toolResults,
      counters,
      libraryStore: libCheck.store,
    });
    if (exRes.error) {
      pushDefect(exRes.error);
      continue;
    }
    const astraErr = await validateCaseAstraAndLibrary({
      cid,
      task,
      caseRecord: c,
      members,
      exhibitTexts: exRes.exhibitTexts,
      libraryStore: libCheck.store,
    });
    if (astraErr) {
      pushDefect(astraErr);
      continue;
    }

    const chkRes = await validateCaseChecksCitationsAndHash({
      cid,
      task,
      language,
      caseRecord: c,
      members,
      exhibitTexts: exRes.exhibitTexts,
      exhibitHashes: exRes.exhibitHashes,
      proseSegments,
      lastAssistantText,
    });
    if (chkRes.error) pushDefect(chkRes.error);
    if (chkRes.isProgramTest) counters.programTestCases += 1;
    if (chkRes.hasRubric) rubricCases += 1;
    if (chkRes.hasNoise) counters.noiseCases += 1;
    if (chkRes.hasLateCorrection) counters.noiseLateCorrection += 1;
    if (chkRes.caseRawHash) caseRawHashes.push(chkRes.caseRawHash);

    if (requireCourseCorrection) {
      const gmRes = validateCaseGroundingAndMeta(cid, c, exRes.exhibitTexts, lastAssistantText);
      if (gmRes.error || !gmRes.meta) {
        pushDefect(gmRes.error || `Case ${cid}: invalid grounding metadata`);
      } else {
        if (gmRes.meta.hasGrounding) counters.groundingCases += 1;
        if (gmRes.meta.skill === 'presentation') counters.presentationCases += 1;
        else if (gmRes.meta.skill === 'explanation') counters.explanationCases += 1;
        uniqueFamilies.add(gmRes.meta.familyId);
        caseMetas.push(gmRes.meta);
      }
      const recRes = await validateCaseReceiptsDocReadAndNumbers(
        cid,
        task,
        c.messages as Record<string, unknown>[],
        exRes.exhibitTexts,
        c.answer,
        lastAssistantText,
        members
      );
      if (recRes.error) pushDefect(recRes.error);
      else {
        if (recRes.hasReceipt) counters.receiptVerifiedCases += 1;
        counters.assistantChars += recRes.assistantChars;
        counters.toolChars += recRes.toolChars;
      }
      const chainErr = validateDependentToolChain(cid, task, c.messages as Record<string, unknown>[]);
      if (chainErr) pushDefect(chainErr);
      const appPresErr = validateApproachAndPresentation(cid, c, lastAssistantText, exRes.exhibitTexts);
      if (appPresErr) pushDefect(appPresErr);
      semanticSignals.push(inspectCaseSemanticSignals(c, exRes.exhibitTexts, lastAssistantText));
    }
    for (const ex of (c.exhibits as Record<string, unknown>[]) || []) {
      if (
        ex &&
        ex.invented === false &&
        typeof ex.source_url === 'string' &&
        ex.source_url.trim()
      ) {
        openWebUrls.push(ex.source_url.trim());
      }
    }
  }

  const openSeedErr = checkAntiRepetitionOpenSeedMonoculture(openWebUrls);
  if (openSeedErr) pushDefect(openSeedErr);

  if (requireCourseCorrection && collectedDefects.length === 0) {
    const batchMixErr = validateBatchCourseMix(parsedCases, caseMetas, {
      noiseCases: counters.noiseCases,
      multiExhibit2Plus: counters.multiExhibit2PlusCases,
      assistantChars: counters.assistantChars,
      toolChars: counters.toolChars,
      targetMixTag,
      declaredTools,
    });
    if (batchMixErr) pushDefect(batchMixErr);
    const batchSemErr = validateBatchSemanticQuality(parsedCases, caseMetas, semanticSignals, targetMixTag);
    if (batchSemErr) pushDefect(batchSemErr);
  }

  if (collectedDefects.length > 0) {
    return {
      valid: false,
      defects: collectedDefects,
      batchId,
      caseIds: [],
      caseRawHashes: [],
      summary: null,
    };
  }

  if (requireToolReasoning) {
    const batchReasoningErr = validateBatchToolReasoning(counters.totalToolTurns, counters.reasonedToolTurns);
    if (batchReasoningErr) return fail(batchReasoningErr);
  }

  return {
    valid: true,
    defects: [],
    batchId,
    caseIds: Array.from(new Set(caseIds)),
    caseRawHashes: Array.from(new Set(caseRawHashes)),
    summary: {
      format_version: R12_FORMAT_VERSION,
      case_count: parsedCases.length,
      tasks: counters.tasks,
      languages: counters.languages,
      difficulties: counters.difficulties,
      multiturn_10plus: counters.multiturn10Plus,
      tools_chain_count: counters.toolsChainCount,
      tools_with_recovery: counters.toolsWithRecovery,
      noise_cases: counters.noiseCases,
      noise_late_correction: counters.noiseLateCorrection,
      program_test_cases: counters.programTestCases,
      long_doc_cases: counters.longDocCases,
      repo_agent_cases: counters.repoAgentCases,
      repo_grounded_cases: counters.repoGroundedCases,
      frontier_32k_cases: counters.frontier32kCases,
      multi_exhibit_cases: counters.multiExhibitCases,
      multi_exhibit_2plus_cases: counters.multiExhibit2PlusCases,
      grounding_cases: counters.groundingCases,
      receipt_verified_cases: counters.receiptVerifiedCases,
      presentation_cases: counters.presentationCases,
      explanation_cases: counters.explanationCases,
      assistant_chars: counters.assistantChars,
      tool_chars: counters.toolChars,
      family_count: uniqueFamilies.size,
      max_exhibit_chars: counters.maxExhibitChars,
      multi_file_repo_cases: counters.multiFileRepoCases,
      max_repo_files: counters.maxRepoFiles,
      open_license_cases: counters.openLicenseCases,
      unique_system_prompts: counters.uniqueSystemPrompts.size,
      rubric_cases: rubricCases,
      total_tool_turns: counters.totalToolTurns,
      reasoned_tool_turns: counters.reasonedToolTurns,
      tool_reasoning_cases: counters.toolReasoningCases,
    },
  };
}
