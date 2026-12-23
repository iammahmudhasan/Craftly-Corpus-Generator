/**
 * Text hygiene (CORPUS-NOTE-20DEC-NIGHT §7): every string in a case and every text exhibit
 * is UTF-8 in NFC form, with no invisible character that is not part of the spelling:
 * byte-order mark, soft hyphen, zero-width space, word joiner and direction marks are
 * refused anywhere. ZWJ and ZWNJ stay only where Bangla spelling needs them (between two
 * Bangla characters, e.g. র‍্য, ক্‌ষ) and ZWJ inside an emoji sequence. Required from
 * TEXT_HYGIENE_REQUIRED_FROM, the same 22 Dec cut-over as the note fields.
 * Identical copy in supabase/functions/corpus-upload/r12_text_hygiene.ts.
 */
export const TEXT_HYGIENE_REQUIRED_FROM = Date.parse('2026-12-21T18:00:00Z');

const BANNED: Record<number, string> = {
  0xfeff: 'byte-order mark (U+FEFF)',
  0x00ad: 'soft hyphen (U+00AD)',
  0x200b: 'zero-width space (U+200B)',
  0x2060: 'word joiner (U+2060)',
  0x200e: 'left-to-right mark (U+200E)',
  0x200f: 'right-to-left mark (U+200F)',
  0x061c: 'Arabic letter mark (U+061C)',
  0x202a: 'direction embedding (U+202A)',
  0x202b: 'direction embedding (U+202B)',
  0x202c: 'direction pop (U+202C)',
  0x202d: 'direction override (U+202D)',
  0x202e: 'direction override (U+202E)',
  0x2066: 'direction isolate (U+2066)',
  0x2067: 'direction isolate (U+2067)',
  0x2068: 'direction isolate (U+2068)',
  0x2069: 'direction isolate (U+2069)',
};
const SUSPECT_RE = /[\uFEFF\u00AD\u200B\u2060\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069\u200C\u200D]/;

const isBangla = (cp: number | undefined) => cp !== undefined && cp >= 0x0980 && cp <= 0x09ff;
const isEmojiPart = (cp: number | undefined) =>
  cp !== undefined && (cp >= 0x1f000 || (cp >= 0x2600 && cp <= 0x27bf) || cp === 0xfe0f || (cp >= 0x1f3fb && cp <= 0x1f3ff));

/** The first hygiene problem in one string, or null. */
export function textHygieneProblem(text: string): string | null {
  if (SUSPECT_RE.test(text)) {
    const cps = Array.from(text, (ch) => ch.codePointAt(0) as number);
    for (let i = 0; i < cps.length; i++) {
      const cp = cps[i];
      if (BANNED[cp]) return `contains a ${BANNED[cp]} at character ${i}; remove it`;
      if (cp === 0x200c || cp === 0x200d) {
        const prev = cps[i - 1];
        const next = cps[i + 1];
        const bangla = isBangla(prev) && isBangla(next);
        const emoji = cp === 0x200d && isEmojiPart(prev) && isEmojiPart(next);
        if (!bangla && !emoji) {
          return `contains a ${cp === 0x200d ? 'zero-width joiner (U+200D)' : 'zero-width non-joiner (U+200C)'} at character ${i} that is not inside a Bangla word; keep joiners only where the spelling needs them`;
        }
      }
    }
  }
  if (text.normalize('NFC') !== text) return 'is not in Unicode NFC form; save the text NFC-normalised (for example য় as য + ়)';
  return null;
}

/** Good text with its form repaired: NFC, and none of the invisible characters that are refused. No word changes. */
export function repairTextHygiene(text: string): string {
  let out = text;
  if (SUSPECT_RE.test(out)) {
    const cps = Array.from(out);
    const code = cps.map((ch) => ch.codePointAt(0) as number);
    out = cps
      .filter((_, i) => {
        if (BANNED[code[i]]) return false;
        if (code[i] !== 0x200c && code[i] !== 0x200d) return true;
        return (isBangla(code[i - 1]) && isBangla(code[i + 1])) || (code[i] === 0x200d && isEmojiPart(code[i - 1]) && isEmojiPart(code[i + 1]));
      })
      .join('');
  }
  return out.normalize('NFC');
}

/** The same for every string inside a parsed record; true when something changed. */
export function repairHygieneInPlace(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  let changed = false;
  const box = value as Record<string, unknown>;
  for (const [k, v] of Object.entries(box)) {
    if (typeof v === 'string') {
      const next = repairTextHygiene(v);
      if (next !== v) {
        box[k] = next;
        changed = true;
      }
    } else if (repairHygieneInPlace(v)) changed = true;
  }
  return changed;
}

function walk(value: unknown, where: string, out: { err: string | null }): void {
  if (out.err) return;
  if (typeof value === 'string') {
    const p = textHygieneProblem(value);
    if (p) out.err = `${where} ${p}`;
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => walk(v, `${where}[${i}]`, out));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) walk(v, where ? `${where}.${k}` : k, out);
  }
}

/** First hygiene problem in the case's strings or its exhibit texts, or null. */
export function validateTextHygiene(
  cid: string,
  c: Record<string, unknown>,
  exhibitTexts: Map<string, string>,
  now: number = Date.now()
): string | null {
  if (now < TEXT_HYGIENE_REQUIRED_FROM) return null;
  const out = { err: null as string | null };
  walk(c, '', out);
  if (out.err) return `Case ${cid}: ${out.err}`;
  for (const [exId, text] of exhibitTexts) {
    const p = textHygieneProblem(text);
    if (p) return `Case ${cid}: exhibit "${exId}" ${p}`;
  }
  return null;
}
