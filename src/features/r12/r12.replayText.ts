// Text helpers of the R12.5 replay gate: exhibit pages, numbers on screen, the user's words,
// and the program rules. Shared byte for byte with the edge copy (r12_replay_text.ts).

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
export const toAsciiDigits = (raw: string): string =>
  raw.replace(/[\u09E6-\u09EF]/g, (ch) => String(BN_DIGITS.indexOf(ch)));

const PAGE_MARKER_RE = /^\[Page (\d+)\]/gm; // a marker starts a line; "see [Page 5]" in running text is not one

/** The exact text of pages `spec` ("3" or "3-5") of an exhibit, or the reason it is invalid. */
export function slicePages(text: string, spec: unknown): { text: string } | { error: string } {
  const raw = typeof spec === 'number' ? String(spec) : typeof spec === 'string' ? toAsciiDigits(spec.trim()) : '';
  const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(raw);
  if (!m) return { error: `pages "${String(spec ?? '')}" is not "N" or "N-M"` };
  const start = Number(m[1]);
  const end = Number(m[2] ?? m[1]);
  const markers = [...text.matchAll(PAGE_MARKER_RE)].map((x) => ({ page: Number(x[1]), at: x.index ?? 0 }));
  if (markers.length === 0) {
    if (start !== 1 || end !== 1) return { error: `pages "${raw}" is past the end (this exhibit has one page)` };
    return { text };
  }
  const first = markers.find((x) => x.page === start);
  const last = markers.find((x) => x.page === end);
  if (start < 1 || end < start || !first || !last) {
    return { error: `pages "${raw}" is not a page range of the exhibit (pages 1-${markers[markers.length - 1].page})` };
  }
  const next = markers.find((x) => x.at > last.at && x.page !== end);
  return { text: text.slice(first.at, next ? next.at : text.length) };
}

/** True when a tool result is the page text itself (only trailing whitespace may differ). */
export const sameText = (shown: string, page: string): boolean =>
  shown === page || shown.replace(/\s+$/, '') === page.replace(/\s+$/, '');

// A Bangla suffix may follow a number (১০টা); a Latin letter before or after makes it a label (e1, v2, 5mg).
const NUM_RE = /(?<![A-Za-z0-9_.])\d+(?:,\d{2,3})*(?:\.\d+)?(?![A-Za-z0-9_])/g;
const CODE_AND_LABEL_RE = /```[\s\S]*?```|`[^`]*`|\[[A-Za-z0-9][A-Za-z0-9._-]{0,63}\]|https?:\/\/\S+/g;
const ORDINAL_RE = /(?:^|\n)\s*(?:[-*•]\s*)?(?:#{1,3}\s*)?(?:\*{1,2})?(?:(?:Step|ধাপ|Slide|স্লাইড)\s*[-#:]?\s*\d{1,3}|\d{1,3}[.):])(?=\s|\*)/gi;

const canon = (tok: string): string => {
  const t = tok.replace(/,/g, '');
  if (!t.includes('.')) return t.replace(/^0+(?=\d)/, '');
  return t.replace(/^0+(?=\d)/, '').replace(/0+$/, '').replace(/\.$/, '');
};

// Thousands (1,234,567) or lakh (12,34,567) grouping; anything else with commas is a list ("0,30,45", "240,178").
const GROUPED_RE = /^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d+)?$/;
const tokensOf = (tok: string): string[] =>
  !tok.includes(',') || GROUPED_RE.test(tok) ? [canon(tok)] : tok.split(',').filter(Boolean).map(canon);

/** Every number written in a text, in a canonical form (ASCII digits, no separators). */
export function numbersIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of toAsciiDigits(text.normalize('NFC')).matchAll(NUM_RE)) {
    // On screen, "240,178" in a CSV row may be two cells as well as one grouped number.
    out.add(canon(m[0]));
    for (const t of m[0].split(',')) if (t) out.add(canon(t));
  }
  // "19th" on a page shows 19, so a Bangla answer may write ১৯ শতক.
  for (const m of toAsciiDigits(text).matchAll(/(?<![A-Za-z0-9_.,])(\d{1,3})(?:st|nd|rd|th)\b/gi)) out.add(canon(m[1]));
  return out;
}

/** Numbers an assistant message states, leaving out code, labels, links, list markers and 0-9. */
export function statedNumbers(text: string): string[] {
  const clean = toAsciiDigits(text.normalize('NFC')).replace(CODE_AND_LABEL_RE, ' ').replace(ORDINAL_RE, ' ');
  const out: string[] = [];
  for (const m of clean.matchAll(NUM_RE)) {
    for (const c of tokensOf(m[0])) {
      if (!c.includes('.') && c.length === 1) continue;
      out.push(c);
    }
  }
  return out;
}

/** True when `stated` is `shown` rounded to fewer decimal places ("0.85" or "1" from a printed 0.8471). */
export function isRoundingOf(stated: string, shown: string): boolean {
  const places = stated.includes('.') ? stated.length - stated.indexOf('.') - 1 : 0;
  const shownPlaces = shown.includes('.') ? shown.length - shown.indexOf('.') - 1 : 0;
  if (shownPlaces <= places) return false;
  const diff = Math.abs(Number(shown) - Number(stated));
  return Number.isFinite(diff) && diff <= 0.5 * 10 ** -places + 1e-12;
}

const WORD_RE = /[\p{L}\p{M}\p{N}]+/gu;
export const wordsIn = (text: string): string[] =>
  [...toAsciiDigits(text.normalize('NFC').toLowerCase()).matchAll(WORD_RE)].map((m) => m[0]);
const isBangla = (w: string) => /[\u0980-\u09FF]/.test(w);
const isLatin = (w: string) => /[A-Za-z]/.test(w);

/** Null when every query word is the user's; otherwise the first failing reason. */
export function checkQueryWords(query: string, userText: string): string | null {
  const user = wordsIn(userText);
  const userSet = new Set(user);
  for (const w of wordsIn(query)) {
    if (userSet.has(w)) continue;
    const credited = user.some((u) => {
      const [s, l] = u.length <= w.length ? [u, w] : [w, u];
      return [...s].length >= 3 && l.startsWith(s);
    });
    if (credited) continue;
    if ((isBangla(w) && !user.some(isBangla)) || (isLatin(w) && !user.some(isLatin))) {
      return `the search query is in a script the user did not use ("${w}"); write the query in the user's own script`;
    }
    return `the search query uses a word the user did not write ("${w}")`;
  }
  return null;
}

/** Standard-library modules a python.run program may import (pure computation, no files or network). */
export const PYTHON_ALLOWED_MODULES = new Set([
  '__future__', 'abc', 'array', 'base64', 'binascii', 'bisect', 'calendar', 'cmath', 'collections',
  'contextlib', 'copy', 'csv', 'dataclasses', 'datetime', 'decimal', 'difflib', 'doctest', 'enum',
  'fractions', 'functools', 'graphlib', 'hashlib', 'heapq', 'hmac', 'io', 'itertools', 'json', 'math',
  'numbers', 'operator', 'pprint', 'random', 're', 'reprlib', 'statistics', 'string', 'struct', 'sys',
  'textwrap', 'time', 'typing', 'unicodedata', 'unittest', 'uuid', 'zoneinfo',
]);

const FORBIDDEN_CALL_RE =
  /\b(?:exec|eval|compile|__import__|breakpoint|open)\s*\(|\bos\.\w+|\bsubprocess\b|\bPopen\b|\bsocket\b|\bsystem\s*\(|\bread_excel\b|\bopenpyxl\b|\bxlrd\b|\bshutil\b|\bpathlib\b|\bwrite_text\b|\bwrite_bytes\b/;

/** Null when a program imports only allowed or visible modules and calls nothing forbidden. */
export function checkPythonProgram(code: string, visibleModules: Set<string>): string | null {
  const body = code.replace(/#[^\n]*/g, '');
  const mods: string[] = [];
  for (const m of body.matchAll(/^[ \t]*import[ \t]+([\w., \t]+)/gm)) {
    for (const part of m[1].split(',')) mods.push(part.trim().split(/\s+/)[0].split('.')[0]);
  }
  for (const m of body.matchAll(/^[ \t]*from[ \t]+([\w.]+)[ \t]+import\b/gm)) mods.push(m[1].split('.')[0]);
  for (const mod of mods) {
    if (!mod || PYTHON_ALLOWED_MODULES.has(mod) || visibleModules.has(mod)) continue;
    return `program imports a module that is not in the session ("${mod}"); inline the helper or attach it as a visible file before the call`;
  }
  const bad = FORBIDDEN_CALL_RE.exec(body);
  if (bad) return `program calls a forbidden function ("${bad[0].trim()}"); use plain computation on visible values`;
  return null;
}

const SAVE_VERB_RE =
  /\b(?:saved|created|wrote|written|exported|generated|stored|attached)\b|সংরক্ষণ|সেভ|তৈরি করা হয়েছে|তৈরি করেছি|এক্সপোর্ট|লিখে রাখা/i;
const FILE_NAME_RE = /[\w\-.\u0980-\u09FF/]+\.(?:docx|xlsx|pptx|pdf|csv|md|txt|json|html|xml)\b/gi;

/** File names an assistant message says it saved or created. */
export function claimedFiles(text: string): string[] {
  const out: string[] = [];
  for (const sentence of text.split(/(?<=[.!?।])\s+|\n+/)) {
    if (!SAVE_VERB_RE.test(sentence)) continue;
    for (const m of sentence.matchAll(FILE_NAME_RE)) out.push(baseName(m[0]));
  }
  return out;
}

export const baseName = (p: string): string => p.replace(/[`'"*]/g, '').split('/').pop()!.toLowerCase();
