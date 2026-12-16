import {
  BD_MOBILE_REGEX,
  DOTTED_TRIPLE_REGEX,
  EMAIL_REGEX,
  EX_BRACKET_REGEX,
  FENCE_CODE_REGEX,
  FILE_LINE_REF_REGEX,
  HMS_TIME_REGEX,
  ISO_DATE_REGEX,
  JSON_ARRAY_LITERAL_REGEX,
  NID_LABELED_REGEX,
  PADDING_REGEX,
  SAFE_EMAIL_DOMAINS,
  TECH_ALNUM_REGEX,
  URL_REGEX,
  UUID_REGEX,
} from './r12.constants';

/** Computes lowercase hex SHA-256 digest via WebCrypto subtle API. */
export async function sha256HexBytes(data: Uint8Array | string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('WebCrypto subtle SHA-256 unavailable');
  }
  const bytes =
    typeof data === 'string'
      ? new TextEncoder().encode(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Decodes strict UTF-8 without BOM or CRLF and verifies NFC normalization. */
export function decodeStrictText(bytes: Uint8Array, label: string): { text: string | null; defect: string | null } {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let text: string;
  try {
    text = decoder.decode(bytes);
  } catch {
    return { text: null, defect: `${label}: invalid UTF-8 encoding` };
  }
  if (text.startsWith('\uFEFF')) {
    return { text: null, defect: `${label}: UTF-8 BOM is not allowed` };
  }
  if (text.includes('\r')) {
    return { text: null, defect: `${label}: CRLF line endings found (use LF only)` };
  }
  if (typeof text.normalize === 'function' && text !== text.normalize('NFC')) {
    return { text: null, defect: `${label}: text is not Unicode NFC normalized (Bangla য় ড় ঢ় must be NFC)` };
  }
  return { text, defect: null };
}

/** Returns whether a zip member path holds UTF-8 text content. */
export function isLikelyTextPath(path: string): boolean {
  const lower = path.toLowerCase();
  return (
    lower.endsWith('.txt') ||
    lower.endsWith('.md') ||
    lower.endsWith('.json') ||
    lower.endsWith('.jsonl') ||
    lower.endsWith('.csv') ||
    lower.endsWith('.tsv') ||
    lower.endsWith('.html') ||
    lower.endsWith('.htm') ||
    lower.endsWith('.xml') ||
    lower.endsWith('.py') ||
    lower.endsWith('.js') ||
    lower.endsWith('.ts') ||
    lower.endsWith('.log') ||
    lower.endsWith('.yaml') ||
    lower.endsWith('.yml')
  );
}

/** Rejects un-anonymized emails, phone numbers, or national ID numbers. */
export function checkPii(text: string, label: string): string | null {
  for (const match of text.matchAll(EMAIL_REGEX)) {
    const domain = String(match[1] || '').toLowerCase();
    if (!SAFE_EMAIL_DOMAINS.has(domain) && !domain.endsWith('.example') && !domain.endsWith('.test')) {
      return `${label}: possible personal email (${match[0]}) — remove real personal data`;
    }
  }
  for (const match of text.matchAll(BD_MOBILE_REGEX)) {
    const digits = match[0].replace(/^\+?88/, '');
    if (!/^01[3-9]0{7,8}$/.test(digits) && digits !== '01700000000' && digits !== '01800000000') {
      return `${label}: possible personal phone number (${match[0]}) — use anonymized placeholders`;
    }
  }
  if (NID_LABELED_REGEX.test(text)) {
    return `${label}: possible personal ID / NID number — remove real personal data`;
  }
  return null;
}

/** Rejects administrative appendix padding and repeated 6+ line boilerplate. */
export function checkNoPadding(text: string, label: string): string | null {
  if (PADDING_REGEX.test(text)) {
    return `${label}: contains forbidden "Administrative appendix" template padding`;
  }
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length >= 80 && /[A-Za-z\u0980-\u09FF]/.test(l) && !/^[=_\-*~#|+:\s]+$/.test(l));
  if (lines.length >= 6) {
    const freq = new Map<string, number>();
    for (const l of lines) {
      const n = (freq.get(l) ?? 0) + 1;
      if (n >= 6) {
        return `${label}: repeated templated boilerplate lines detected`;
      }
      freq.set(l, n);
    }
  }
  return null;
}

/** Checks whether a URL uses an RFC 2606 `.example` domain. */
export function isExampleUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return (
      host.endsWith('.example') ||
      host === 'example.com' ||
      host === 'example.org' ||
      host === 'example.net' ||
      host.endsWith('.example.com') ||
      host.endsWith('.example.org') ||
      host.endsWith('.example.net')
    );
  } catch {
    return false;
  }
}

function stripJsonObjectsFromText(text: string, onJson?: (slice: string) => string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') return onJson ? onJson(text) : ' ';
    } catch {
      // Fall through to selective inline JSON object stripping
    }
  }
  if (!text.includes('{')) return text;
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === '{') {
      let k = i + 1;
      while (k < text.length && /\s/.test(text[k])) k++;
      if (k < text.length && (text[k] === '"' || text[k] === '}')) {
        let depth = 0;
        let inStr = false;
        let escaped = false;
        let matchedEnd = -1;
        for (let j = i; j < text.length; j++) {
          const ch = text[j];
          if (inStr) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === '"') inStr = false;
          } else {
            if (ch === '"') inStr = true;
            else if (ch === '{') depth++;
            else if (ch === '}') {
              depth--;
              if (depth === 0) {
                matchedEnd = j;
                break;
              }
            }
          }
        }
        if (matchedEnd !== -1) {
          try {
            const parsed = JSON.parse(text.slice(i, matchedEnd + 1));
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              out.push(onJson ? onJson(text.slice(i, matchedEnd + 1)) : ' ');
              i = matchedEnd + 1;
              continue;
            }
          } catch {
            // Not valid JSON; keep scanning normally
          }
        }
      }
    }
    out.push(text[i]);
    i++;
  }
  return out.join('');
}

function stripNonProseForDigits(text: string): string {
  return stripJsonObjectsFromText(text)
    .replace(FENCE_CODE_REGEX, ' ')
    .replace(JSON_ARRAY_LITERAL_REGEX, ' ')
    .replace(URL_REGEX, ' ')
    .replace(UUID_REGEX, ' ')
    .replace(FILE_LINE_REF_REGEX, ' ')
    .replace(ISO_DATE_REGEX, ' ')
    .replace(HMS_TIME_REGEX, ' ')
    .replace(EX_BRACKET_REGEX, ' ')
    .replace(TECH_ALNUM_REGEX, ' ')
    .replace(DOTTED_TRIPLE_REGEX, ' ');
}

const BN_NUM_CHARS = '০১২৩৪৫৬৭৮৯';

/** Converts bare digits in prose (`toBn`: ASCII->Bangla, `toEn`: Bangla->ASCII) while preserving code, JSON, URLs, IDs, dates, and technical tokens. */
export function convertProseDigitsInText(text: string, toBn: boolean): string {
  const trigger = toBn ? /[0-9]/ : /[\u09E6-\u09EF]/;
  if (!text || !trigger.test(text)) return text;
  const saved: string[] = [];
  const hold = (seg: string): string => {
    const idx = saved.length;
    saved.push(seg);
    const alpha = idx.toString(16).replace(/[0-9]/g, (d) => String.fromCharCode(103 + Number(d)));
    return `\uE000P${alpha}\uE001`;
  };
  let work = stripJsonObjectsFromText(text, hold);
  for (const pat of [
    FENCE_CODE_REGEX,
    JSON_ARRAY_LITERAL_REGEX,
    URL_REGEX,
    UUID_REGEX,
    FILE_LINE_REF_REGEX,
    ISO_DATE_REGEX,
    HMS_TIME_REGEX,
    EX_BRACKET_REGEX,
    TECH_ALNUM_REGEX,
    DOTTED_TRIPLE_REGEX,
  ]) {
    work = work.replace(pat, (m) => hold(m));
  }
  work = toBn
    ? work.replace(/[0-9]/g, (d) => BN_NUM_CHARS[Number(d)])
    : work.replace(/[\u09E6-\u09EF]/g, (d) => String(BN_NUM_CHARS.indexOf(d)));
  return work.replace(/\uE000P([a-p]+)\uE001/g, (_, tag: string) => {
    const hex = tag.replace(/[g-p]/g, (c) => String(c.charCodeAt(0) - 103));
    return saved[parseInt(hex, 16)] ?? '';
  });
}

/** Converts bare ASCII digits in Bangla prose to `০–৯` while preserving protected tokens. */
export function normalizeBnMixedDigitsInText(text: string): string {
  return convertProseDigitsInText(text, true);
}

/** Rejects mixing Bangla and Western numerals in pure `en`/`bn` prose. */
export function checkConsistentDigits(proseSegments: string[], language: string, caseId: string): string | null {
  if (language === 'mixed') return null;
  const prose = proseSegments.map((s) => stripNonProseForDigits(s)).join(' ');
  const bnMatch = prose.match(/[\u09E6-\u09EF]+/);
  const asciiMatch = prose.match(/[0-9]+(?:\.[0-9]+)?/);
  if (bnMatch && asciiMatch) {
    return `Case ${caseId}: inconsistent numerals in prose (mixes Bangla "${bnMatch[0]}" and Western "${asciiMatch[0]}")`;
  }
  return null;
}
