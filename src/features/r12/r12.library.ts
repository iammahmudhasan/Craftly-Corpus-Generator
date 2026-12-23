import { checkAntiRepetitionExhibit, checkExhibitCompressionRatio } from './r12.antiRepetition';
import { BENCHMARK_MARKERS_REGEX, SAFE_ID_REGEX, SHA256_HEX_REGEX } from './r12.constants';
import { checkNoPadding, checkPii, decodeStrictText, isLikelyTextPath, sha256HexBytes } from './r12.textModel';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const AI_AUTHOR_RE = /\b(?:gemini|gmni|claude|chat\s*gpt|gpt-\d[\w.-]*|openai|anthropic|astra|deepseek|llama-\d)\b/i;
/** A page at a real address: its own words, tables and repeated lines are not the author's. */
const REAL_PAGE_RE = /^https?:\/\/(?!(?:[^/]*\.)?example(?:\.(?:com|org|net))?(?:[:/]|$))/i;
const PROPOSAL_MODES = new Set(['direct', 'neutral_expansion']);
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const UTF8_ENCODER = new TextEncoder();

export interface LibraryDocEntry {
  doc_id: string;
  version: string;
  path: string;
  issued_at: string;
  first_public_at: string;
  effective_from: string;
  effective_to: string | null;
  supersedes: string | null;
  scope: string | string[] | null;
  author: string;
  source_url: string;
  licence: string;
}

export interface LibraryStore {
  docsById: Map<string, LibraryDocEntry>;
  docTexts: Map<string, string>;
  docBytes: Map<string, Uint8Array>;
  scorerByCaseId: Map<string, Record<string, unknown>>;
}

function emptyStore(): LibraryStore {
  return {
    docsById: new Map(),
    docTexts: new Map(),
    docBytes: new Map(),
    scorerByCaseId: new Map(),
  };
}

function isNonEmptyScope(val: unknown): boolean {
  if (typeof val === 'string') return val.trim().length > 0;
  if (Array.isArray(val)) return val.length > 0 && val.every((x) => typeof x === 'string' && x.trim().length > 0);
  return false;
}

/** Reads one entry of the index into the store; returns what is wrong with it, or null. */
async function readLibraryDoc(
  raw: unknown,
  i: number,
  libIndexPath: string,
  members: Map<string, Uint8Array>,
  store: LibraryStore
): Promise<string | null> {
  const d = raw as Record<string, unknown> | null;
  if (!d || typeof d !== 'object' || Array.isArray(d)) {
    return `${libIndexPath}: documents[${i}] must be an object`;
  }
  const docId = typeof d.doc_id === 'string' ? d.doc_id.trim() : '';
  const version = typeof d.version === 'string' || typeof d.version === 'number' ? String(d.version).trim() : '';
  const docPath = typeof d.path === 'string' ? d.path.trim() : '';
  if (!SAFE_ID_REGEX.test(docId)) return `${libIndexPath}: documents[${i}] invalid doc_id`;
  if (store.docsById.has(docId)) return `${libIndexPath}: duplicate doc_id "${docId}"`;
  if (!version) return `${libIndexPath}: doc "${docId}" missing version`;
  if (!docPath.startsWith('library/') || !members.has(docPath)) {
    return `${libIndexPath}: doc "${docId}" missing file at "${docPath}"`;
  }
  const rawBytes = members.get(docPath)!;
  if (d.sha256 !== undefined) {
    const expectedSha = String(d.sha256).toLowerCase();
    if (!SHA256_HEX_REGEX.test(expectedSha) || (await sha256HexBytes(rawBytes)) !== expectedSha) {
      return `${libIndexPath}: doc "${docId}" sha256 mismatch`;
    }
  }
  const issuedAt = typeof d.issued_at === 'string' ? d.issued_at.trim() : '';
  const firstPub = typeof d.first_public_at === 'string' ? d.first_public_at.trim() : '';
  const effFrom = typeof d.effective_from === 'string' ? d.effective_from.trim() : '';
  const effTo = d.effective_to === null || d.effective_to === undefined ? null : String(d.effective_to).trim();
  if (!ISO_DATE_RE.test(issuedAt) || !ISO_DATE_RE.test(firstPub) || !ISO_DATE_RE.test(effFrom)) {
    return `${libIndexPath}: doc "${docId}" requires ISO issued_at, first_public_at, and effective_from`;
  }
  if (effTo !== null && effTo !== '' && !ISO_DATE_RE.test(effTo)) {
    return `${libIndexPath}: doc "${docId}" invalid effective_to date`;
  }
  const author = String(d.author ?? d.publisher ?? '').trim();
  if (!author || AI_AUTHOR_RE.test(author)) {
    return `${libIndexPath}: doc "${docId}" requires named human author/publisher`;
  }
  const licence = typeof d.licence === 'string' ? d.licence.trim() : '';
  const srcUrl = typeof d.source_url === 'string' ? d.source_url.trim() : '';
  if (!licence || !srcUrl || BENCHMARK_MARKERS_REGEX.test(srcUrl) || BENCHMARK_MARKERS_REGEX.test(licence)) {
    return `${libIndexPath}: doc "${docId}" requires valid source_url and licence`;
  }
  const scopeRaw = d.effective_scope ?? d.scope ?? null;
  if (scopeRaw !== null && scopeRaw !== undefined && !isNonEmptyScope(scopeRaw)) {
    return `${libIndexPath}: doc "${docId}" invalid scope`;
  }

  store.docBytes.set(docId, rawBytes);
  if (isLikelyTextPath(docPath)) {
    const textDec = decodeStrictText(rawBytes, docPath);
    if (textDec.defect || textDec.text === null) return textDec.defect || `${docPath}: invalid UTF-8`;
    const realPage = REAL_PAGE_RE.test(srcUrl);
    if (!realPage && AI_AUTHOR_RE.test(textDec.text)) {
      return `${docPath}: library document must not contain AI model/vendor attributions`;
    }
    const padErr = realPage ? null : checkNoPadding(textDec.text, docPath);
    if (padErr) return padErr;
    const piiErr = checkPii(textDec.text, docPath);
    if (piiErr) return piiErr;
    const dotIdx = docPath.lastIndexOf('.');
    const ext = dotIdx >= 0 ? docPath.slice(dotIdx).toLowerCase() : '.txt';
    const repErr =
      checkAntiRepetitionExhibit('library', docId, textDec.text, ext, realPage) ??
      (await checkExhibitCompressionRatio('library', docId, rawBytes));
    if (repErr) return repErr;
    store.docTexts.set(docId, textDec.text);
  }

  store.docsById.set(docId, {
    doc_id: docId,
    version,
    path: docPath,
    issued_at: issuedAt,
    first_public_at: firstPub,
    effective_from: effFrom,
    effective_to: effTo,
    supersedes: typeof d.supersedes === 'string' && d.supersedes.trim() ? d.supersedes.trim() : null,
    scope: scopeRaw as string | string[] | null,
    author,
    source_url: srcUrl,
    licence,
  });
  return null;
}

/** Parses and validates shared `library/` store and optional `scorer_only.jsonl` metadata. */
export async function validateLibraryArchiveStore(
  members: Map<string, Uint8Array>
): Promise<{ errors: string[]; store: LibraryStore }> {
  const store = emptyStore();
  const errors: string[] = [];
  const hasLibFiles = Array.from(members.keys()).some((p) => p.startsWith('library/'));
  const libIndexPath = members.has('library/index.json')
    ? 'library/index.json'
    : members.has('library/manifest.json')
      ? 'library/manifest.json'
      : null;

  if (hasLibFiles && !libIndexPath) {
    return { errors: [...errors, 'library/ folder requires library/index.json metadata index'], store };
  }

  if (libIndexPath) {
    const dec = decodeStrictText(members.get(libIndexPath)!, libIndexPath);
    if (dec.defect || dec.text === null) {
      return { errors: [...errors, dec.defect || `${libIndexPath}: invalid encoding`], store };
    }
    let parsedIdx: unknown;
    try {
      parsedIdx = JSON.parse(dec.text);
    } catch {
      return { errors: [...errors, `${libIndexPath}: invalid JSON`], store };
    }
    const rawDocs = Array.isArray(parsedIdx)
      ? parsedIdx
      : parsedIdx && typeof parsedIdx === 'object' && Array.isArray((parsedIdx as Record<string, unknown>).documents)
        ? ((parsedIdx as Record<string, unknown>).documents as unknown[])
        : parsedIdx && typeof parsedIdx === 'object' && Array.isArray((parsedIdx as Record<string, unknown>).docs)
          ? ((parsedIdx as Record<string, unknown>).docs as unknown[])
          : null;
    if (!rawDocs) {
      return { errors: [...errors, `${libIndexPath}: expected documents[] array`], store };
    }

    for (let i = 0; i < rawDocs.length; i++) {
      const problem = await readLibraryDoc(rawDocs[i], i, libIndexPath, members, store);
      if (problem) errors.push(problem);
    }
  }

  for (const [mPath, mBytes] of members.entries()) {
    if (mPath === 'scorer_only.jsonl' || (mPath.startsWith('scorer/') && mPath.endsWith('.jsonl'))) {
      const dec = decodeStrictText(mBytes, mPath);
      if (dec.defect || dec.text === null) return { errors: [...errors, dec.defect || `${mPath}: invalid UTF-8`], store };
      for (const ln of dec.text.split('\n').filter((l) => l.trim().length > 0)) {
        let rec: unknown;
        try {
          rec = JSON.parse(ln);
        } catch {
          return { errors: [...errors, `${mPath}: invalid JSON line`], store };
        }
        const obj = rec as Record<string, unknown> | null;
        const cid = obj && typeof obj.case_id === 'string' ? obj.case_id.trim() : '';
        if (!SAFE_ID_REGEX.test(cid)) return { errors: [...errors, `${mPath}: missing valid case_id`], store };
        store.scorerByCaseId.set(cid, obj!);
      }
    }
  }

  return { errors, store };
}

/** Validates Astra A/B/C metadata, byte_start/byte_end UTF-8 slices, and library references on a case. */
export async function validateCaseAstraAndLibrary(params: {
  cid: string;
  task: string;
  caseRecord: Record<string, unknown>;
  members: Map<string, Uint8Array>;
  exhibitTexts: Map<string, string>;
  libraryStore: LibraryStore;
}): Promise<string | null> {
  const { cid, task, caseRecord: c, members, exhibitTexts, libraryStore } = params;

  if (c.capture_date !== undefined || c.question_published_at !== undefined) {
    const cap = typeof c.capture_date === 'string' ? c.capture_date.trim() : '';
    const pub = typeof c.question_published_at === 'string' ? c.question_published_at.trim() : '';
    if (!ISO_DATE_RE.test(cap) || !ISO_DATE_RE.test(pub)) {
      return `Case ${cid}: capture_date and question_published_at must both be valid ISO dates`;
    }
    const capTs = Date.parse(cap);
    const pubTs = Date.parse(pub);
    if (!Number.isFinite(capTs) || !Number.isFinite(pubTs) || pubTs <= capTs) {
      return `Case ${cid}: question_published_at (${pub}) must be strictly after capture_date (${cap})`;
    }
  }

  if (c.seen_anywhere !== undefined && typeof c.seen_anywhere !== 'boolean') {
    return `Case ${cid}: seen_anywhere must be a boolean`;
  }
  if (c.effective_scope !== undefined && c.effective_scope !== null && !isNonEmptyScope(c.effective_scope)) {
    return `Case ${cid}: effective_scope must be a non-empty string or string[]`;
  }

  if (c.library_refs !== undefined) {
    if (!Array.isArray(c.library_refs)) return `Case ${cid}: library_refs must be an array`;
    for (let i = 0; i < c.library_refs.length; i++) {
      const ref = c.library_refs[i];
      const docId =
        typeof ref === 'string'
          ? ref.trim()
          : ref && typeof ref === 'object' && typeof (ref as Record<string, unknown>).doc_id === 'string'
            ? String((ref as Record<string, unknown>).doc_id).trim()
            : '';
      if (!docId || !libraryStore.docsById.has(docId)) {
        return `Case ${cid}: library_refs[${i}] references unknown doc_id "${docId}"`;
      }
    }
  }

  for (const spanKey of ['passages', 'citations', 'noise'] as const) {
    const arr = c[spanKey];
    if (!Array.isArray(arr)) continue;
    for (let i = 0; i < arr.length; i++) {
      const sp = arr[i] as Record<string, unknown> | null;
      if (!sp || typeof sp !== 'object') continue;
      if (sp.byte_start !== undefined || sp.byte_end !== undefined) {
        const bs = sp.byte_start;
        const be = sp.byte_end;
        if (typeof bs !== 'number' || !Number.isInteger(bs) || typeof be !== 'number' || !Number.isInteger(be) || bs < 0 || be <= bs) {
          return `Case ${cid}: ${spanKey}[${i}] invalid byte_start/byte_end`;
        }
        const refId = String(sp.doc_id || sp.exhibit_id || '').trim();
        const rawText = libraryStore.docTexts.get(refId) ?? exhibitTexts.get(refId);
        if (rawText === undefined) return `Case ${cid}: ${spanKey}[${i}] unknown byte-offset source "${refId}"`;
        const rawBytes = libraryStore.docBytes.get(refId) ?? UTF8_ENCODER.encode(rawText);
        if (be > rawBytes.byteLength) return `Case ${cid}: ${spanKey}[${i}] byte_end exceeds source bytes`;
        try {
          if (UTF8_DECODER.decode(rawBytes.slice(bs, be)) !== sp.quote) {
            return `Case ${cid}: ${spanKey}[${i}] UTF-8 byte slice [${bs}:${be}] does not match quote`;
          }
        } catch {
          return `Case ${cid}: ${spanKey}[${i}] byte_start/byte_end splits a multi-byte UTF-8 sequence`;
        }
      }
    }
  }

  if (task === 'discovery.search') {
    const checkerPath = typeof c.checker === 'string' ? c.checker.trim() : '';
    if (c.checker_hash !== undefined) {
      const ch = String(c.checker_hash).toLowerCase();
      const chBytes = members.get(checkerPath);
      if (!SHA256_HEX_REGEX.test(ch) || !chBytes || (await sha256HexBytes(chBytes)) !== ch) {
        return `Case ${cid}: checker_hash mismatch for ${checkerPath}`;
      }
    }
    const atts = Array.isArray(c.attempts) ? (c.attempts as Record<string, unknown>[]) : [];
    for (let i = 0; i < atts.length; i++) {
      const pm = atts[i]?.proposal_mode;
      if (pm !== undefined && !PROPOSAL_MODES.has(String(pm))) {
        return `Case ${cid}: attempts[${i}].proposal_mode must be "direct" or "neutral_expansion"`;
      }
    }
  }

  return null;
}
