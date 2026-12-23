import { checkAntiRepetitionExhibit, checkExhibitCompressionRatio } from './r12_anti_repetition.ts';
import { sha256Hex } from './static_worker.ts';

const BENCHMARK_MARKERS_REGEX = /\b(gsm8k|humaneval|mmlu|mbpp|hellaswag)\b/i;
const SAFE_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const AI_AUTHOR_RE = /\b(?:gemini|gmni|claude|chat\s*gpt|gpt-\d[\w.-]*|openai|anthropic|astra|deepseek|llama-\d)\b/i;
/** A page at a real address: its own words, tables and repeated lines are not the author's. */
const REAL_PAGE_RE = /^https?:\/\/(?!(?:[^/]*\.)?example(?:\.(?:com|org|net))?(?:[:/]|$))/i;
const PROPOSAL_MODES = new Set(['direct', 'neutral_expansion']);
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const UTF8_ENCODER = new TextEncoder();

export interface EdgeLibraryHelpers {
  decodeStrictText: (bytes: Uint8Array, label: string) => string;
  assertNoPadding: (txt: string, label: string) => void;
  assertNoPii: (txt: string, label: string) => void;
  isLikelyTextPath: (path: string) => boolean;
}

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

/** Parses and validates shared `library/` store and optional `scorer_only.jsonl` metadata in Edge worker. */
export async function validateLibraryArchiveStore(
  members: Map<string, Uint8Array>,
  helpers: EdgeLibraryHelpers
): Promise<{ error: string | null; store: LibraryStore }> {
  const { decodeStrictText, assertNoPadding, assertNoPii, isLikelyTextPath } = helpers;
  const store = emptyStore();
  const hasLibFiles = Array.from(members.keys()).some((p) => p.startsWith('library/'));
  const libIndexPath = members.has('library/index.json')
    ? 'library/index.json'
    : members.has('library/manifest.json')
      ? 'library/manifest.json'
      : null;

  if (hasLibFiles && !libIndexPath) {
    return { error: 'library/ folder requires library/index.json metadata index', store };
  }

  if (libIndexPath) {
    let idxText: string;
    try {
      idxText = decodeStrictText(members.get(libIndexPath)!, libIndexPath);
    } catch (e) {
      return { error: e instanceof Error ? e.message : `${libIndexPath}: invalid UTF-8`, store };
    }
    let parsedIdx: unknown;
    try {
      parsedIdx = JSON.parse(idxText);
    } catch {
      return { error: `${libIndexPath}: invalid JSON`, store };
    }
    const rawDocs = Array.isArray(parsedIdx)
      ? parsedIdx
      : parsedIdx && typeof parsedIdx === 'object' && Array.isArray((parsedIdx as Record<string, unknown>).documents)
        ? ((parsedIdx as Record<string, unknown>).documents as unknown[])
        : parsedIdx && typeof parsedIdx === 'object' && Array.isArray((parsedIdx as Record<string, unknown>).docs)
          ? ((parsedIdx as Record<string, unknown>).docs as unknown[])
          : null;
    if (!rawDocs) {
      return { error: `${libIndexPath}: expected documents[] array`, store };
    }

    for (let i = 0; i < rawDocs.length; i++) {
      const d = rawDocs[i] as Record<string, unknown> | null;
      if (!d || typeof d !== 'object' || Array.isArray(d)) {
        return { error: `${libIndexPath}: documents[${i}] must be an object`, store };
      }
      const docId = typeof d.doc_id === 'string' ? d.doc_id.trim() : '';
      const version = typeof d.version === 'string' || typeof d.version === 'number' ? String(d.version).trim() : '';
      const docPath = typeof d.path === 'string' ? d.path.trim() : '';
      if (!SAFE_ID_REGEX.test(docId)) return { error: `${libIndexPath}: documents[${i}] invalid doc_id`, store };
      if (store.docsById.has(docId)) return { error: `${libIndexPath}: duplicate doc_id "${docId}"`, store };
      if (!version) return { error: `${libIndexPath}: doc "${docId}" missing version`, store };
      if (!docPath.startsWith('library/') || !members.has(docPath)) {
        return { error: `${libIndexPath}: doc "${docId}" missing file at "${docPath}"`, store };
      }
      const rawBytes = members.get(docPath)!;
      if (d.sha256 !== undefined) {
        const expectedSha = String(d.sha256).toLowerCase();
        if (!SHA256_HEX_REGEX.test(expectedSha) || (await sha256Hex(rawBytes)) !== expectedSha) {
          return { error: `${libIndexPath}: doc "${docId}" sha256 mismatch`, store };
        }
      }
      const issuedAt = typeof d.issued_at === 'string' ? d.issued_at.trim() : '';
      const firstPub = typeof d.first_public_at === 'string' ? d.first_public_at.trim() : '';
      const effFrom = typeof d.effective_from === 'string' ? d.effective_from.trim() : '';
      const effTo = d.effective_to === null || d.effective_to === undefined ? null : String(d.effective_to).trim();
      if (!ISO_DATE_RE.test(issuedAt) || !ISO_DATE_RE.test(firstPub) || !ISO_DATE_RE.test(effFrom)) {
        return {
          error: `${libIndexPath}: doc "${docId}" requires ISO issued_at, first_public_at, and effective_from`,
          store,
        };
      }
      if (effTo !== null && effTo !== '' && !ISO_DATE_RE.test(effTo)) {
        return { error: `${libIndexPath}: doc "${docId}" invalid effective_to date`, store };
      }
      const author = String(d.author ?? d.publisher ?? '').trim();
      if (!author || AI_AUTHOR_RE.test(author)) {
        return { error: `${libIndexPath}: doc "${docId}" requires named human author/publisher`, store };
      }
      const licence = typeof d.licence === 'string' ? d.licence.trim() : '';
      const srcUrl = typeof d.source_url === 'string' ? d.source_url.trim() : '';
      if (!licence || !srcUrl || BENCHMARK_MARKERS_REGEX.test(srcUrl) || BENCHMARK_MARKERS_REGEX.test(licence)) {
        return { error: `${libIndexPath}: doc "${docId}" requires valid source_url and licence`, store };
      }
      const scopeRaw = d.effective_scope ?? d.scope ?? null;
      if (scopeRaw !== null && scopeRaw !== undefined && !isNonEmptyScope(scopeRaw)) {
        return { error: `${libIndexPath}: doc "${docId}" invalid scope`, store };
      }

      store.docBytes.set(docId, rawBytes);
      if (isLikelyTextPath(docPath)) {
        const realPage = REAL_PAGE_RE.test(srcUrl);
        let textDec: string;
        try {
          textDec = decodeStrictText(rawBytes, docPath);
          if (!realPage) assertNoPadding(textDec, docPath);
          assertNoPii(textDec, docPath);
        } catch (e) {
          return { error: e instanceof Error ? e.message : `${docPath}: invalid library text`, store };
        }
        if (!realPage && AI_AUTHOR_RE.test(textDec)) {
          return { error: `${docPath}: library document must not contain AI model/vendor attributions`, store };
        }
        const dotIdx = docPath.lastIndexOf('.');
        const ext = dotIdx >= 0 ? docPath.slice(dotIdx).toLowerCase() : '.txt';
        const repErr =
          checkAntiRepetitionExhibit('library', docId, textDec, ext, realPage) ??
          (await checkExhibitCompressionRatio('library', docId, rawBytes));
        if (repErr) return { error: repErr, store };
        store.docTexts.set(docId, textDec);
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
    }
  }

  for (const [mPath, mBytes] of members.entries()) {
    if (mPath === 'scorer_only.jsonl' || (mPath.startsWith('scorer/') && mPath.endsWith('.jsonl'))) {
      let dec: string;
      try {
        dec = decodeStrictText(mBytes, mPath);
      } catch (e) {
        return { error: e instanceof Error ? e.message : `${mPath}: invalid UTF-8`, store };
      }
      for (const ln of dec.split('\n').filter((l) => l.trim().length > 0)) {
        let rec: unknown;
        try {
          rec = JSON.parse(ln);
        } catch {
          return { error: `${mPath}: invalid JSON line`, store };
        }
        const obj = rec as Record<string, unknown> | null;
        const cid = obj && typeof obj.case_id === 'string' ? obj.case_id.trim() : '';
        if (!SAFE_ID_REGEX.test(cid)) return { error: `${mPath}: missing valid case_id`, store };
        store.scorerByCaseId.set(cid, obj!);
      }
    }
  }

  return { error: null, store };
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
      if (!SHA256_HEX_REGEX.test(ch) || !chBytes || (await sha256Hex(chBytes)) !== ch) {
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
