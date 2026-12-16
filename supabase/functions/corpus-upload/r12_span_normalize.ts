import { collectDeliverableExhibitIds } from './r12_self_citation.ts';

const SURROGATE_PAIR_RE = /[\uD800-\uDFFF]/;
const PROMOTE_SLIDE_LABEL_RE = /(?:Slide|স্লাইড)\s*[-#:.]?\s*[\d০-৯]+/i;

/** Normalizes UTF-8 BOM and CRLF/CR line endings losslessly. */
export function normalizeTextEncoding(raw: string): { text: string; changed: boolean } {
  let out = raw;
  if (out.startsWith('\uFEFF')) out = out.slice(1);
  if (out.includes('\r')) out = out.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  return { text: out, changed: out !== raw };
}

function normalizePunctChar(ch: string): string {
  if (ch === '\u00A0' || ch === '\u2007' || ch === '\u202F' || ch === '\u200B') return ' ';
  if (ch === '“' || ch === '”') return '"';
  if (ch === '‘' || ch === '’') return "'";
  if (ch === '–' || ch === '—') return '-';
  return ch;
}

function sliceCodepoints(text: string, chars: string[] | null, start: number, end: number): string {
  return chars ? chars.slice(start, end).join('') : text.slice(start, end);
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findCodepointSpan(
  exText: string,
  exChars: string[] | null,
  rawQuote: string
): { quote: string; start: number; end: number } | null {
  const candidates: string[] = [];
  const pushCand = (s: string) => {
    if (s && !candidates.includes(s)) candidates.push(s);
  };
  pushCand(rawQuote);
  pushCand(rawQuote.trim());
  const unwrapped = rawQuote
    .trim()
    .replace(/^(?:\.\.\.|…)+\s*/, '')
    .replace(/\s*(?:\.\.\.|…)+$/, '')
    .replace(/^["“](.+)["”]$/, '$1')
    .trim();
  if (unwrapped.length >= 8) pushCand(unwrapped);

  for (const candidate of candidates) {
    const utf16Idx = exText.indexOf(candidate);
    if (utf16Idx < 0) continue;
    const cpStart = exChars ? Array.from(exText.slice(0, utf16Idx)).length : utf16Idx;
    const cpLen = exChars ? Array.from(candidate).length : candidate.length;
    return { quote: candidate, start: cpStart, end: cpStart + cpLen };
  }
  for (const candidate of candidates) {
    const parts = candidate.split(/\s+/).filter(Boolean);
    if (candidate.length >= 8 && parts.length >= 2) {
      const wsRe = new RegExp(parts.map(escapeRegExp).join('\\s+'), 'g');
      let firstMatch: RegExpExecArray | null = null;
      let count = 0;
      let m: RegExpExecArray | null;
      while ((m = wsRe.exec(exText)) !== null) {
        count += 1;
        if (count === 1) firstMatch = m;
        if (count > 1) break;
      }
      if (count === 1 && firstMatch) {
        const matched = firstMatch[0];
        const cpStart = exChars ? Array.from(exText.slice(0, firstMatch.index)).length : firstMatch.index;
        const cpLen = exChars ? Array.from(matched).length : matched.length;
        return { quote: matched, start: cpStart, end: cpStart + cpLen };
      }
    }
  }
  const origChars = exChars ?? Array.from(exText);
  const normChars: string[] = [];
  const cpStarts: number[] = [];
  const cpEnds: number[] = [];
  for (let i = 0; i < origChars.length; ) {
    if (i + 1 < origChars.length && (origChars[i + 1] === '\u09BC' || /[\u0300-\u036f]/.test(origChars[i + 1]))) {
      const pairNfc = (origChars[i] + origChars[i + 1]).normalize('NFC');
      if (Array.from(pairNfc).length === 1) {
        normChars.push(normalizePunctChar(pairNfc));
        cpStarts.push(i);
        cpEnds.push(i + 2);
        i += 2;
        continue;
      }
    }
    normChars.push(normalizePunctChar(origChars[i].normalize('NFC')));
    cpStarts.push(i);
    cpEnds.push(i + 1);
    i += 1;
  }
  const normStr = normChars.join('');
  for (const candidate of candidates) {
    const normCand = Array.from(candidate.normalize('NFC')).map(normalizePunctChar).join('');
    if (normCand.length < 8) continue;
    const hit = normStr.indexOf(normCand);
    if (hit < 0) continue;
    const secondHit = normStr.indexOf(normCand, hit + 1);
    if (secondHit >= 0 && normCand.length < 16) continue;
    let u = 0;
    let startK = -1;
    let endK = -1;
    const hitEnd = hit + normCand.length;
    for (let k = 0; k < normChars.length; k++) {
      if (u === hit && startK < 0) startK = k;
      u += normChars[k].length;
      if (u === hitEnd) {
        endK = k;
        break;
      }
    }
    if (startK >= 0 && endK >= startK) {
      const cpStart = cpStarts[startK];
      const cpEnd = cpEnds[endK];
      const matched = sliceCodepoints(exText, exChars, cpStart, cpEnd);
      return { quote: matched, start: cpStart, end: cpEnd };
    }
  }
  return null;
}

/**
 * Recomputes exact Unicode codepoint offsets across passages/citations/noise (with unique
 * whitespace-collapse verbatim snapping) and promotes already-grounded passage quotes into
 * citations[] when referenced inline via [exhibit_id] in the final assistant turn.
 */
export function normalizeSpansAndPromoteCitations(
  c: Record<string, unknown>,
  exhibitTexts: Map<string, string>
): boolean {
  let changed = false;
  const exhibitSpanIndex = new Map<string, { text: string; chars: string[] | null }>();
  for (const [exId, exText] of exhibitTexts.entries()) {
    exhibitSpanIndex.set(exId, {
      text: exText,
      chars: SURROGATE_PAIR_RE.test(exText) ? Array.from(exText) : null,
    });
  }

  for (const spanKey of ['passages', 'citations', 'noise'] as const) {
    const arr = c[spanKey];
    if (!Array.isArray(arr)) continue;
    for (const rawSpan of arr) {
      if (!rawSpan || typeof rawSpan !== 'object' || Array.isArray(rawSpan)) continue;
      const span = rawSpan as Record<string, unknown>;
      const exId = typeof span.exhibit_id === 'string' ? span.exhibit_id.trim() : '';
      const quote = typeof span.quote === 'string' ? normalizeTextEncoding(span.quote).text : '';
      const exEntry = exhibitSpanIndex.get(exId);
      if (!quote || !exEntry) continue;
      const cs = span.char_start;
      const ce = span.char_end;
      const maxLen = exEntry.chars ? exEntry.chars.length : exEntry.text.length;
      if (
        typeof cs === 'number' &&
        Number.isInteger(cs) &&
        typeof ce === 'number' &&
        Number.isInteger(ce) &&
        cs >= 0 &&
        ce > cs &&
        ce <= maxLen &&
        sliceCodepoints(exEntry.text, exEntry.chars, cs, ce) === quote
      ) {
        if (span.quote !== quote) {
          span.quote = quote;
          changed = true;
        }
        continue;
      }
      const resolved = findCodepointSpan(exEntry.text, exEntry.chars, quote);
      if (!resolved) continue;
      if (span.quote !== resolved.quote || span.char_start !== resolved.start || span.char_end !== resolved.end) {
        span.quote = resolved.quote;
        span.char_start = resolved.start;
        span.char_end = resolved.end;
        changed = true;
      }
    }
  }

  if (Array.isArray(c.messages) && Array.isArray(c.citations) && exhibitSpanIndex.size > 0) {
    let lastAsst = '';
    for (let i = c.messages.length - 1; i >= 0; i--) {
      const m = c.messages[i] as Record<string, unknown> | null;
      if (m && m.role === 'assistant' && typeof m.content === 'string' && m.content.trim()) {
        lastAsst = m.content;
        break;
      }
    }
    if (lastAsst) {
      const citedIds = new Set(
        (c.citations as Record<string, unknown>[])
          .map((x) => (typeof x?.exhibit_id === 'string' ? x.exhibit_id.trim() : ''))
          .filter(Boolean)
      );
      const passageByEx = new Map<string, Record<string, unknown>>();
      for (const p of [...(Array.isArray(c.passages) ? (c.passages as Record<string, unknown>[]) : []), ...(Array.isArray(c.noise) ? (c.noise as Record<string, unknown>[]) : [])]) {
        const exId = typeof p?.exhibit_id === 'string' ? p.exhibit_id.trim() : '';
        if (exId && !passageByEx.has(exId) && typeof p.quote === 'string' && typeof p.char_start === 'number' && typeof p.char_end === 'number') {
          passageByEx.set(exId, p);
        }
      }
      const deliverableIds = collectDeliverableExhibitIds(c.exhibits);
      const cleanedAsst = lastAsst.replace(/```[\s\S]*?```/g, ' ');
      const bracketRe = /\[([A-Za-z0-9][A-Za-z0-9._-]{0,63})\]/g;
      let bm: RegExpExecArray | null;
      while ((bm = bracketRe.exec(cleanedAsst)) !== null) {
        const tok = bm[1];
        // Never promote a citation to the assistant's own deliverable.
        if (!exhibitSpanIndex.has(tok) || citedIds.has(tok) || deliverableIds.has(tok)) continue;
        let spanRec = passageByEx.get(tok);
        if (!spanRec) {
          const exEntry = exhibitSpanIndex.get(tok)!;
          const firstLine = exEntry.text.split('\n').map((s) => s.trim()).find((s) => s.length > 0) ?? '';
          // A slide heading is what a deck says, not evidence; leave it for the author to cite properly.
          if (PROMOTE_SLIDE_LABEL_RE.test(firstLine)) continue;
          const sliced = firstLine ? Array.from(firstLine).slice(0, 180).join('') : '';
          const resolved = sliced ? findCodepointSpan(exEntry.text, exEntry.chars, sliced) : null;
          if (resolved) spanRec = { quote: resolved.quote, char_start: resolved.start, char_end: resolved.end };
        }
        if (!spanRec) continue;
        (c.citations as Record<string, unknown>[]).push({
          claim: 'Verified exhibit reference',
          exhibit_id: tok,
          quote: spanRec.quote,
          char_start: spanRec.char_start,
          char_end: spanRec.char_end,
        });
        citedIds.add(tok);
        changed = true;
      }
    }
  }

  if (Array.isArray(c.exhibits) && Array.isArray(c.messages)) {
    const msgs = c.messages as Record<string, unknown>[];
    const userTurns = Math.max(1, msgs.filter((m) => m && m.role === 'user').length);
    const uaUserPrefix: number[] = [];
    let uSeen = 0;
    for (const m of msgs) {
      if (!m || typeof m !== 'object') continue;
      if (m.role === 'user') {
        uSeen += 1;
        uaUserPrefix.push(uSeen);
      } else if (m.role === 'assistant') {
        uaUserPrefix.push(Math.max(1, uSeen));
      }
    }
    for (const rawEx of c.exhibits) {
      if (!rawEx || typeof rawEx !== 'object' || Array.isArray(rawEx)) continue;
      const ex = rawEx as Record<string, unknown>;
      const fvt = ex.first_visible_turn;
      if (typeof fvt !== 'number' || !Number.isInteger(fvt) || fvt < 1) {
        ex.first_visible_turn = 1;
        changed = true;
      } else if (fvt > userTurns) {
        const mapped = fvt <= uaUserPrefix.length ? uaUserPrefix[fvt - 1] : userTurns;
        ex.first_visible_turn = Math.max(1, Math.min(userTurns, mapped));
        changed = true;
      }
    }
  }

  return changed;
}

/** Extracts decoded text for each declared exhibit in a case, resolving binary companion .txt files. */
export function collectCaseExhibitTexts(
  c: Record<string, unknown>,
  members: Map<string, Uint8Array>,
  decoder: TextDecoder
): Map<string, string> {
  const out = new Map<string, string>();
  if (!Array.isArray(c.exhibits)) return out;
  for (const rawEx of c.exhibits) {
    if (!rawEx || typeof rawEx !== 'object') continue;
    const ex = rawEx as Record<string, unknown>;
    const exId = typeof ex.exhibit_id === 'string' ? ex.exhibit_id.trim() : '';
    const relPath = typeof ex.path === 'string' ? ex.path.trim() : '';
    if (!exId || !relPath) continue;
    const textPath = typeof ex.text_path === 'string' ? ex.text_path.trim() : '';
    const candidatePaths = /\.(?:pdf|docx|xlsx|csv)$/i.test(relPath)
      ? [textPath, relPath.replace(/\.[^.]+$/, '.txt'), `${relPath}.txt`, relPath].filter(Boolean)
      : [relPath];
    for (const candPath of candidatePaths) {
      const rawBytes = members.get(candPath);
      if (!rawBytes) continue;
      try {
        out.set(exId, normalizeTextEncoding(decoder.decode(rawBytes)).text);
        break;
      } catch {
        // Binary exhibit without valid UTF-8 decoding; continue to companion text fallback
      }
    }
  }
  return out;
}
