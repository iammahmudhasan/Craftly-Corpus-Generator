import { validateCaseRubricItems } from '../../lib/r12Rubric';
import {
  CITATION_REQUIRED_TASKS,
  EX_BRACKET_REGEX,
  FENCE_CODE_REGEX,
  KNOWN_EX_PREFIX_REGEX,
  R12_VALID_CHECK_TYPES,
} from './r12.constants';
import { findSelfCitationError } from './r12.selfCitation';
import { quotedWithDigits, withoutQuotes } from './r12.answerSpan';
import { checkConsistentDigits, sha256HexBytes } from './r12.textModel';
import { extractNumericCandidates, validateSimpleJsonSchema } from './r12.toolModel';
import { exactMismatchMessage, sameExactAnswer } from './r12.intakeTolerance';

/** Validates case answer, check definition, rubric, citations, inline brackets, noise, and returns hash. */
export async function validateCaseChecksCitationsAndHash(params: {
  cid: string;
  task: string;
  language: string;
  caseRecord: Record<string, unknown>;
  members: Map<string, Uint8Array>;
  exhibitTexts: Map<string, string>;
  exhibitHashes: string[];
  proseSegments: string[];
  lastAssistantText: string;
}): Promise<{
  error: string | null;
  caseRawHash?: string;
  isProgramTest?: boolean;
  hasRubric?: boolean;
  hasNoise?: boolean;
  hasLateCorrection?: boolean;
}> {
  const {
    cid,
    task,
    language,
    caseRecord: c,
    members,
    exhibitTexts,
    exhibitHashes,
    proseSegments,
    lastAssistantText,
  } = params;

  if (c.answer === undefined || c.answer === null) {
    return { error: `Case ${cid}: missing answer` };
  }
  if (!c.check || typeof c.check !== 'object' || Array.isArray(c.check)) {
    return { error: `Case ${cid}: missing check object` };
  }
  const chk = c.check as Record<string, unknown>;
  const chkType = typeof chk.type === 'string' ? chk.type.trim() : '';
  if (!R12_VALID_CHECK_TYPES.has(chkType)) {
    return { error: `Case ${cid}: invalid check.type "${chkType}"` };
  }

  if (typeof c.answer === 'string' && task !== 'output.structured' && chkType !== 'json_schema') {
    proseSegments.push(c.answer);
  }

  const quotes = quotedWithDigits(c, exhibitTexts);
  const digitErr = checkConsistentDigits(proseSegments.map((s) => withoutQuotes(s, quotes)), language, cid);
  if (digitErr) return { error: digitErr };

  let isProgramTest = false;
  if (chkType === 'program_tests') {
    const hasProg = Array.from(members.keys()).some((p) => p.startsWith(`programs/${cid}/`));
    if (!hasProg) {
      return { error: `Case ${cid}: check.type="program_tests" requires files under programs/${cid}/` };
    }
    isProgramTest = true;
  } else if (chkType === 'json_schema') {
    let parsedAns: unknown = c.answer;
    if (typeof parsedAns === 'string') {
      try {
        parsedAns = JSON.parse(parsedAns);
      } catch {
        return { error: `Case ${cid}: check.type="json_schema" requires JSON-valid answer` };
      }
    }
    if (chk.schema && typeof chk.schema === 'object' && !Array.isArray(chk.schema)) {
      const schemaErr = validateSimpleJsonSchema(parsedAns, chk.schema as Record<string, unknown>);
      if (schemaErr) {
        return { error: `Case ${cid}: answer failed check.schema (${schemaErr})` };
      }
    }
  } else if (chkType === 'number') {
    const candidates = extractNumericCandidates(c.answer);
    if (candidates.length === 0) {
      return { error: `Case ${cid}: check.type="number" requires numeric answer` };
    }
    const rawExp = chk.value !== undefined ? chk.value : chk.expected;
    const expCandidates = rawExp !== undefined ? extractNumericCandidates(rawExp) : [];
    if (expCandidates.length > 0) {
      const expNum = expCandidates[0];
      const baseTol = typeof chk.tolerance === 'number' ? chk.tolerance : 1e-6;
      const tol =
        task === 'discovery.search' ? Math.min(baseTol, Math.max(1e-6, Math.abs(expNum) * 1e-6)) : baseTol;
      if (!candidates.some((cand) => Math.abs(cand - expNum) <= tol)) {
        return { error: `Case ${cid}: numeric answer (${candidates[0]}) does not match expected (${expNum})` };
      }
    }
  } else if (chkType === 'exact') {
    const expVal = chk.expected !== undefined ? chk.expected : chk.value;
    if (expVal !== undefined && !sameExactAnswer(c.answer, expVal)) {
      return { error: exactMismatchMessage(cid, c.answer, expVal) };
    }
  }

  if (task === 'documents.create') {
    const slidesArr = Array.isArray(c.slides) ? (c.slides as Record<string, unknown>[]) : [];
    const slidesText = slidesArr
      .map((s, idx) => {
        const title = typeof s?.title === 'string' ? s.title : '';
        const bullets = Array.isArray(s?.bullets) ? s.bullets.map(String).join('\n') : '';
        return `Slide ${idx + 1}: ${title}\n${title}\n${bullets}`;
      })
      .join('\n');
    const allAsst = Array.isArray(c.messages)
      ? (c.messages as Record<string, unknown>[])
          .filter((m) => m.role === 'assistant' && typeof m.content === 'string')
          .map((m) => m.content as string)
          .join('\n')
      : lastAssistantText;
    const haystack = `${String(c.answer)}\n${allAsst}\n${slidesText}\n${Array.from(exhibitTexts.values()).join('\n')}`;
    const norm = (s: string) =>
      s
        .replace(/[*_`#]+/g, '')
        .replace(/[\u2013\u2014:-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .toLowerCase();
    const normHaystack = norm(haystack);
    for (const reqKey of ['required_elements', 'contains', 'headings', 'values', 'cells']) {
      const reqList = chk[reqKey];
      if (Array.isArray(reqList)) {
        for (const item of reqList) {
          if (typeof item !== 'string') continue;
          const stripped = item.replace(/^(?:Slide|Step|স্লাইড|ধাপ)\s*[-#:]?\s*[\d০-৯]+\s*[:—–.-]\s*/i, '').trim();
          const found =
            haystack.includes(item) ||
            normHaystack.includes(norm(item)) ||
            (stripped.length >= 6 && normHaystack.includes(norm(stripped)));
          if (!found) {
            return { error: `Case ${cid}: documents.create missing required element "${item}"` };
          }
        }
      }
    }
  }

  const rubricCheck = validateCaseRubricItems(
    cid,
    c,
    chk,
    `${String(c.answer)}\n${lastAssistantText}`,
    task === 'documents.create' ? Array.from(exhibitTexts.values()).join('\n') : ''
  );
  if (rubricCheck.error) return { error: rubricCheck.error };

  if (!Array.isArray(c.citations)) {
    return { error: `Case ${cid}: citations must be an array` };
  }
  if (CITATION_REQUIRED_TASKS.has(task) && c.citations.length === 0) {
    return { error: `Case ${cid}: task "${task}" requires at least one verbatim citation in citations[]` };
  }
  const deliverableExIds = new Set<string>();
  if (Array.isArray(c.exhibits)) {
    for (const rawEx of c.exhibits as Record<string, unknown>[]) {
      const exId = typeof rawEx?.exhibit_id === 'string' ? rawEx.exhibit_id.trim() : '';
      if (
        exId &&
        (rawEx?.role === 'deliverable' ||
          rawEx?.source_role === 'deliverable' ||
          rawEx?.kind === 'deliverable' ||
          rawEx?.is_deliverable === true)
      ) {
        deliverableExIds.add(exId);
      }
    }
  }
  const selfCitationErr = findSelfCitationError(cid, c, deliverableExIds);
  if (selfCitationErr) return { error: selfCitationErr };
  const citedExIds = new Set<string>();
  for (let ci = 0; ci < c.citations.length; ci++) {
    const cit = c.citations[ci] as Record<string, unknown>;
    if (!cit || typeof cit !== 'object') {
      return { error: `Case ${cid}: invalid citation at index ${ci}` };
    }
    const exId = typeof cit.exhibit_id === 'string' ? cit.exhibit_id.trim() : '';
    const quote = typeof cit.quote === 'string' ? cit.quote : '';
    const claim = typeof cit.claim === 'string' ? cit.claim.trim() : '';
    if (!claim || !quote) {
      return { error: `Case ${cid}: citation ${ci} must have non-empty claim and quote` };
    }
    if (task === 'documents.create' && deliverableExIds.has(exId)) {
      return { error: `Case ${cid}: documents.create citation ${ci} must cite a source exhibit, not deliverable "${exId}"` };
    }
    const exTxt = exhibitTexts.get(exId);
    if (exTxt === undefined) {
      return { error: `Case ${cid}: citation ${ci} references unknown exhibit_id "${exId}"` };
    }
    if (!exTxt.includes(quote)) {
      return { error: `Case ${cid}: citation ${ci} quote not found verbatim in exhibit "${exId}"` };
    }
    citedExIds.add(exId);
  }

  const strippedAssistant = lastAssistantText.replace(FENCE_CODE_REGEX, ' ');
  for (const m of strippedAssistant.matchAll(EX_BRACKET_REGEX)) {
    const tok = m[1];
    if (exhibitTexts.has(tok)) {
      if (!citedExIds.has(tok)) {
        return { error: `Case ${cid}: inline bracket [${tok}] must also appear in citations` };
      }
    } else if (Array.isArray(c.exhibits) && c.exhibits.length > 0 && KNOWN_EX_PREFIX_REGEX.test(tok)) {
      return { error: `Case ${cid}: inline bracket [${tok}] references unknown exhibit_id` };
    }
  }

  if (chkType === 'citations') {
    if (Array.isArray(chk.required)) {
      for (const reqId of chk.required) {
        if (typeof reqId !== 'string' || !citedExIds.has(reqId)) {
          return { error: `Case ${cid}: check.required exhibit "${String(reqId)}" missing from citations` };
        }
        if (!lastAssistantText.includes(`[${reqId}]`) && !String(c.answer).includes(`[${reqId}]`)) {
          return { error: `Case ${cid}: check.required exhibit "[${reqId}]" missing in assistant answer` };
        }
      }
    }
    if (Array.isArray(chk.contains)) {
      const combined = `${String(c.answer)}\n${lastAssistantText}`;
      for (const needle of chk.contains) {
        if (typeof needle === 'string' && !combined.includes(needle)) {
          return { error: `Case ${cid}: answer missing check.contains substring "${needle}"` };
        }
      }
    }
  }

  let hasNoise = false;
  let hasLateCorrection = false;
  if (c.noise !== undefined) {
    if (!Array.isArray(c.noise)) {
      return { error: `Case ${cid}: noise must be an array` };
    }
    if (c.noise.length > 0) {
      hasNoise = true;
      for (let ni = 0; ni < c.noise.length; ni++) {
        const nItem = c.noise[ni] as Record<string, unknown>;
        if (!nItem || typeof nItem !== 'object' || typeof nItem.relevant !== 'boolean') {
          return { error: `Case ${cid}: noise[${ni}] must include boolean relevant` };
        }
        const nExId = typeof nItem.exhibit_id === 'string' ? nItem.exhibit_id.trim() : '';
        const nQuote = typeof nItem.quote === 'string' ? nItem.quote : '';
        const exTxt = exhibitTexts.get(nExId);
        if (exTxt === undefined) {
          return { error: `Case ${cid}: noise[${ni}] references unknown exhibit_id "${nExId}"` };
        }
        if (!nQuote || !exTxt.includes(nQuote)) {
          return { error: `Case ${cid}: noise[${ni}] quote not found in exhibit "${nExId}"` };
        }
        if (nItem.relevant === true) {
          hasLateCorrection = true;
        }
      }
    }
  }

  exhibitHashes.sort();
  const visiblePayload = (c.messages as Record<string, unknown>[]).map((m) =>
    typeof m.reasoning_content === 'string' && m.reasoning_content
      ? [m.role, m.content ?? '', m.tool_calls ?? null, m.reasoning_content]
      : [m.role, m.content ?? '', m.tool_calls ?? null]
  );
  const caseRawHash = await sha256HexBytes(JSON.stringify([task, visiblePayload, exhibitHashes, c.answer]));

  return {
    error: null,
    caseRawHash,
    isProgramTest,
    hasRubric: rubricCheck.hasRubric,
    hasNoise,
    hasLateCorrection,
  };
}
