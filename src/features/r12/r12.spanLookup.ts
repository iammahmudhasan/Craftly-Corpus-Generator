function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizePunctChar(ch: string): string {
  if (ch === '\u00A0' || ch === '\u2007' || ch === '\u202F' || ch === '\u200B') return ' ';
  if (ch === '“' || ch === '”') return '"';
  if (ch === '‘' || ch === '’') return "'";
  if (ch === '–' || ch === '—') return '-';
  return ch;
}

/** Extracts an inclusive-exclusive Unicode codepoint substring slice. */
export function sliceCodepoints(text: string, chars: string[] | null, start: number, end: number): string {
  return chars ? chars.slice(start, end).join('') : text.slice(start, end);
}

/** Finds verbatim, whitespace-collapsed, or NFC/punctuation-equivalent codepoint span in exhibit text. */
export function findCodepointSpan(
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
