import { validateBatchToolReasoning } from '../../lib/r12Reasoning';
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
import { R12_FORMAT_VERSION } from './r12.constants';
import { readCaseMessages } from './r12.caseMessages';
import { validateCaseExhibitsAndDiscovery } from './r12.exhibits';
import { validateCaseAstraAndLibrary, validateLibraryArchiveStore } from './r12.library';
import { validateR12ManifestAndLayout } from './r12.manifest';
import type { R12ValidationResult } from './r12.types';
import { newR12Counters } from './r12.counters';
import { caseShapeKeys } from './r12.caseShape';
import { newReplayTracker, replaySummary, trackCaseReplay } from './r12.replayGate';

/** Every problem is listed, so one round of fixing can clear them all; this only bounds the list. */
const R12_MAX_LISTED_DEFECTS = 300;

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
  const { batchId, targetMixTag, declaredTools, members, caseIds, parsedCases, intakeContract } = rootCheck;
  const libCheck = await validateLibraryArchiveStore(members);

  const counters = newR12Counters();
  const replay = newReplayTracker();
  let rubricCases = 0;
  const caseRawHashes: string[] = [];
  const openWebUrls: string[] = [];
  const caseMetas: CaseMetaSummary[] = [];
  const semanticSignals: CaseSemanticSignals[] = [];
  const uniqueFamilies = new Set<string>();
  const collectedDefects: string[] = [];
  const pushDefect = (msg: string) => {
    // A page the index check already refused is not named again by every case that uses it.
    if (libCheck.errors.length > 0 && msg.includes('library doc_id')) return;
    if (collectedDefects.length < R12_MAX_LISTED_DEFECTS && !collectedDefects.includes(msg)) collectedDefects.push(msg);
  };

  rootCheck.errors.concat(libCheck.errors).forEach(pushDefect);

  for (const c of parsedCases) {
    const cid = String(c.case_id).trim();
    const read = readCaseMessages(cid, c, { counters, declaredTools, members, requireToolReasoning, requireRepoGrounding });
    if ('error' in read) {
      pushDefect(read.error);
      continue;
    }
    const { task, language, messages, proseSegments, toolCallsById, toolResults, lastAssistantText } = read;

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
      const gmRes = validateCaseGroundingAndMeta(cid, c, exRes.exhibitTexts, lastAssistantText, intakeContract);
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
        messages,
        exRes.exhibitTexts,
        c.answer,
        lastAssistantText,
        members
      );
      if (recRes.error) pushDefect(recRes.error);
      const replayErr = trackCaseReplay(replay, cid, task, c, exRes.exhibitTexts);
      if (replayErr) pushDefect(replayErr);
      else {
        if (recRes.hasReceipt) counters.receiptVerifiedCases += 1;
        counters.assistantChars += recRes.assistantChars;
        counters.toolChars += recRes.toolChars;
      }
      const chainErr = validateDependentToolChain(cid, task, messages);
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
      // Exact page reads and fetches are what the replay asks for, so they do not count against the ratio.
      toolChars: Math.max(0, counters.toolChars - replay.exactChars),
      targetMixTag,
      declaredTools,
      intakeContract,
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
      replay: replaySummary(replay),
      shape_keys: Object.fromEntries(parsedCases.map((c) => [String(c.case_id).trim(), caseShapeKeys(c)])),
    },
  };
}
