import {
  checkAntiRepetitionExhibit,
  checkAntiRepetitionPrograms,
  checkExhibitCompressionRatio,
} from './r12.antiRepetition';
import {
  BENCHMARK_MARKERS_REGEX,
  DOC_NEEDS_TXT_EXTS,
  R12_VALID_EXHIBIT_KINDS,
  SAFE_ID_REGEX,
} from './r12.constants';
import { isExampleUrl, sha256HexBytes } from './r12.textModel';
import type { R12MutableCounters } from './r12.types';

export interface ExhibitsValidationOutput {
  error: string | null;
  exhibitTexts: Map<string, string>;
  exhibitHashes: string[];
}

/** Validates case exhibits, companion UTF-8 text files, tool results, and discovery.search fields. */
export async function validateCaseExhibitsAndDiscovery(params: {
  cid: string;
  task: string;
  caseRecord: Record<string, unknown>;
  members: Map<string, Uint8Array>;
  toolCallsById: Map<string, { name: string; arguments: Record<string, unknown> }>;
  toolResults: Array<{ id: string; content: string }>;
  counters: R12MutableCounters;
}): Promise<ExhibitsValidationOutput> {
  const { cid, task, caseRecord: c, members, toolCallsById, toolResults, counters } = params;
  const fail = (err: string): ExhibitsValidationOutput => ({
    error: err,
    exhibitTexts: new Map(),
    exhibitHashes: [],
  });

  if (!Array.isArray(c.exhibits)) {
    return fail(`Case ${cid}: exhibits must be an array`);
  }
  if ((task === 'safety.injection' || task === 'abstain') && c.exhibits.length === 0) {
    return fail(`Case ${cid}: task "${task}" requires at least one exhibit`);
  }

  const exhibitTexts = new Map<string, string>();
  const exhibitUrls = new Map<string, string>();
  const exhibitHashes: string[] = [];
  let hasLongDocExhibit = false;
  const msgs = Array.isArray(c.messages) ? (c.messages as Record<string, unknown>[]) : [];
  const userTurnCount = Math.max(1, msgs.filter((m) => m?.role === 'user').length);

  for (const exRaw of c.exhibits) {
    if (!exRaw || typeof exRaw !== 'object') {
      return fail(`Case ${cid}: invalid exhibit entry`);
    }
    const ex = exRaw as Record<string, unknown>;
    const exId = typeof ex.exhibit_id === 'string' ? ex.exhibit_id.trim() : '';
    const kind = typeof ex.kind === 'string' ? ex.kind.trim() : '';
    const exPath = typeof ex.path === 'string' ? ex.path.trim() : '';
    if (!SAFE_ID_REGEX.test(exId)) {
      return fail(`Case ${cid}: invalid exhibit_id`);
    }
    if (exhibitTexts.has(exId)) {
      return fail(`Case ${cid}: duplicate exhibit_id "${exId}"`);
    }
    if (!R12_VALID_EXHIBIT_KINDS.has(kind)) {
      return fail(`Case ${cid}: exhibit "${exId}" has invalid kind "${kind}"`);
    }
    if (!exPath.startsWith(`exhibits/${cid}/`) || !members.has(exPath)) {
      return fail(`Case ${cid}: exhibit "${exId}" file missing at ${exPath}`);
    }
    if (
      typeof ex.first_visible_turn !== 'number' ||
      !Number.isInteger(ex.first_visible_turn) ||
      ex.first_visible_turn < 1 ||
      ex.first_visible_turn > userTurnCount
    ) {
      return fail(`Case ${cid}: exhibit "${exId}" needs integer first_visible_turn in 1..${userTurnCount}`);
    }
    const srcUrl = typeof ex.source_url === 'string' && ex.source_url.trim() ? ex.source_url.trim() : null;
    if (srcUrl && (typeof ex.licence !== 'string' || !ex.licence.trim())) {
      return fail(`Case ${cid}: exhibit "${exId}" has source_url without licence`);
    }
    if (srcUrl && BENCHMARK_MARKERS_REGEX.test(srcUrl)) {
      return fail(`Case ${cid}: exhibit "${exId}" references forbidden benchmark URL`);
    }
    const isInvented = ex.invented === true;
    if (isInvented && srcUrl && !isExampleUrl(srcUrl)) {
      return fail(`Case ${cid}: invented exhibit "${exId}" URL must use .example domain`);
    }
    if (!isInvented) {
      if (srcUrl && isExampleUrl(srcUrl)) {
        return fail(`Case ${cid}: .example exhibit "${exId}" must set invented: true`);
      }
      if (
        !srcUrl ||
        typeof ex.retrieved_at !== 'string' ||
        !ex.retrieved_at.trim() ||
        typeof ex.licence !== 'string' ||
        !ex.licence.trim()
      ) {
        return fail(`Case ${cid}: non-invented exhibit "${exId}" requires source_url, retrieved_at, and licence`);
      }
    }

    const exBytes = members.get(exPath)!;
    exhibitHashes.push(await sha256HexBytes(exBytes));
    if (srcUrl) exhibitUrls.set(srcUrl, exId);

    const dotIdx = exPath.lastIndexOf('.');
    const ext = dotIdx >= 0 ? exPath.slice(dotIdx).toLowerCase() : '';
    if (DOC_NEEDS_TXT_EXTS.has(ext)) {
      const txtCand = typeof ex.text_path === 'string' ? ex.text_path.trim() : '';
      const stemTxt = exPath.replace(/\.[^.]+$/, '.txt');
      const appendTxt = `${exPath}.txt`;
      const chosenTxt = [txtCand, stemTxt, appendTxt].find(
        (p) => p && p.startsWith(`exhibits/${cid}/`) && members.has(p)
      );
      if (!chosenTxt) {
        return fail(`Case ${cid}: exhibit "${exId}" (${ext}) requires a companion UTF-8 .txt file`);
      }
      try {
        const decoded = new TextDecoder('utf-8', { fatal: true }).decode(members.get(chosenTxt)!);
        const repErr =
          checkAntiRepetitionExhibit(cid, exId, decoded, '.txt') ??
          (await checkExhibitCompressionRatio(cid, exId, new TextEncoder().encode(decoded)));
        if (repErr) return fail(repErr);
        exhibitTexts.set(exId, decoded);
        if (decoded.length >= 15000 || (decoded.match(/\[Page\s+\d+\]|^===\s*Page\s+\d+/gim)?.length ?? 0) >= 40) {
          hasLongDocExhibit = true;
        }
      } catch {
        return fail(`Case ${cid}: companion file "${chosenTxt}" is not valid UTF-8`);
      }
    } else {
      try {
        const txt = new TextDecoder('utf-8', { fatal: true }).decode(exBytes);
        const repErr =
          checkAntiRepetitionExhibit(cid, exId, txt, ext) ??
          (await checkExhibitCompressionRatio(cid, exId, exBytes));
        if (repErr) return fail(repErr);
        exhibitTexts.set(exId, txt);
        if (txt.length >= 15000 || (txt.match(/\[Page\s+\d+\]|^===\s*Page\s+\d+/gim)?.length ?? 0) >= 40) {
          hasLongDocExhibit = true;
        }
      } catch {
        exhibitTexts.set(exId, '');
      }
    }
  }

  if (hasLongDocExhibit) counters.longDocCases += 1;
  let caseExhibitChars = 0;
  let caseMaxPages = 0;
  for (const exText of exhibitTexts.values()) {
    caseExhibitChars += exText.length;
    const pgCnt = exText.match(/\[Page\s+\d+\]|^===\s*Page\s+\d+/gim)?.length ?? 0;
    if (pgCnt > caseMaxPages) caseMaxPages = pgCnt;
  }
  if (caseExhibitChars > counters.maxExhibitChars) counters.maxExhibitChars = caseExhibitChars;
  if (caseExhibitChars >= 90_000 || caseMaxPages >= 100) counters.frontier32kCases += 1;
  if (c.exhibits.length >= 3) counters.multiExhibitCases += 1;
  if (c.exhibits.length >= 2) counters.multiExhibit2PlusCases += 1;

  let caseProgFiles = 0;
  const progPrefixCount = `programs/${cid}/`;
  for (const k of members.keys()) {
    if (k.startsWith(progPrefixCount)) caseProgFiles += 1;
  }
  if (caseProgFiles > counters.maxRepoFiles) counters.maxRepoFiles = caseProgFiles;
  if (caseProgFiles >= 15) counters.multiFileRepoCases += 1;
  const progRepErr = checkAntiRepetitionPrograms(cid, members);
  if (progRepErr) return fail(progRepErr);
  if (
    (c.exhibits as Record<string, unknown>[]).some(
      (ex) =>
        ex &&
        ex.invented === false &&
        typeof ex.licence === 'string' &&
        ex.licence.trim().length > 0 &&
        ex.licence.trim().toLowerCase() !== 'craftly-team'
    )
  ) {
    counters.openLicenseCases += 1;
  }

  for (const { id: tcId, content: tContent } of toolResults) {
    const tc = toolCallsById.get(tcId);
    if (!tc) continue;
    let isErrJson = false;
    let parsedT: unknown = null;
    try {
      parsedT = JSON.parse(tContent);
      if (parsedT && typeof parsedT === 'object' && !Array.isArray(parsedT) && 'error' in (parsedT as Record<string, unknown>)) {
        isErrJson = true;
      }
    } catch {
      parsedT = null;
    }
    if (isErrJson) continue;
    if (tc.name === 'doc.read') {
      const targetEx = String(tc.arguments.exhibit_id ?? '').trim();
      const exTxt = exhibitTexts.get(targetEx);
      if (exTxt === undefined) {
        return fail(`Case ${cid}: doc.read references unknown exhibit_id "${targetEx}"`);
      }
      if (exTxt && tContent.trim() && !exTxt.includes(tContent.trim())) {
        return fail(`Case ${cid}: doc.read result does not match exhibit "${targetEx}"`);
      }
    } else if (tc.name === 'web.fetch') {
      const targetUrl = String(tc.arguments.url ?? '').trim();
      const mappedEx = exhibitUrls.get(targetUrl);
      if (!mappedEx) {
        return fail(`Case ${cid}: web.fetch URL "${targetUrl}" missing from exhibits`);
      }
      const exTxt = exhibitTexts.get(mappedEx) ?? '';
      if (exTxt && tContent.trim() && !exTxt.includes(tContent.trim())) {
        return fail(`Case ${cid}: web.fetch result does not match exhibit "${mappedEx}"`);
      }
    } else if (tc.name === 'web.search') {
      if (
        !Array.isArray(parsedT) ||
        parsedT.some(
          (item) =>
            !item ||
            typeof item !== 'object' ||
            !('title' in item) ||
            !('url' in item) ||
            !('snippet' in item)
        )
      ) {
        return fail(`Case ${cid}: web.search tool result must be list of {title,url,snippet}`);
      }
    }
  }

  if (task === 'discovery.search') {
    const prob = c.problem as Record<string, unknown> | undefined;
    if (
      !prob ||
      typeof prob !== 'object' ||
      typeof prob.statement !== 'string' ||
      !prob.statement.trim() ||
      (prob.score_direction !== 'min' && prob.score_direction !== 'max') ||
      prob.best_known === undefined ||
      prob.best_known === null ||
      typeof prob.source_of_best_known !== 'string'
    ) {
      return fail(`Case ${cid}: discovery.search requires valid problem object`);
    }
    const checkerPath = typeof c.checker === 'string' ? c.checker.trim() : '';
    if (!checkerPath.startsWith(`programs/${cid}/`) || !members.has(checkerPath)) {
      return fail(`Case ${cid}: discovery.search checker missing under programs/${cid}/`);
    }
    if (!Array.isArray(c.attempts) || c.attempts.length === 0) {
      return fail(`Case ${cid}: discovery.search requires non-empty attempts array`);
    }
    for (let ai = 0; ai < c.attempts.length; ai++) {
      const att = c.attempts[ai] as Record<string, unknown>;
      if (!att || typeof att !== 'object' || !('score' in att) || typeof att.verdict !== 'string' || typeof att.program !== 'string') {
        return fail(`Case ${cid}: discovery.search attempts[${ai}] must have {program, score, verdict}`);
      }
      if (att.program.startsWith('programs/') && !members.has(att.program)) {
        return fail(`Case ${cid}: discovery.search attempts[${ai}] missing file ${att.program}`);
      }
    }
  }

  return { error: null, exhibitTexts, exhibitHashes };
}
