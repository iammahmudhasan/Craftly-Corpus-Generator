/**
 * The reviewer's quote check (CORPUS-NOTE-20DEC-NIGHT §2): every quote in passages[],
 * citations[] and noise[] must equal exhibit[char_start:char_end] of a source exhibit,
 * character for character (code points, like the validator). Quotes from the deliverable
 * (the assistant's own text) or a .pdf/.docx/.xlsx file are broken by definition. The
 * review form shows each quote next to the exhibit text at its span and will not approve a
 * case with a broken one.
 */
import type { ReviewQuoteCheck } from './review.types';

type Json = Record<string, unknown>;

const QUOTE_LISTS = ['passages', 'citations', 'noise'] as const;
const OWN_TEXT_ROLES = new Set(['deliverable', 'output']);
const UNQUOTABLE = /\.(pdf|docx|xlsx)$/i;

/** Checks every quote of one raw case against its exhibits' text. */
export function checkCaseQuotes(c: Json, readText: (path: string) => string | null): ReviewQuoteCheck[] {
  const exhibits = new Map<string, Json>();
  for (const e of Array.isArray(c.exhibits) ? (c.exhibits as Json[]) : []) {
    if (e && typeof e === 'object') exhibits.set(String(e.exhibit_id ?? e.id ?? ''), e);
  }
  const textCache = new Map<string, string | null>();
  const textOf = (path: string) => {
    if (!textCache.has(path)) textCache.set(path, path ? readText(path) : null);
    return textCache.get(path) ?? null;
  };
  const out: ReviewQuoteCheck[] = [];
  const add = (check: ReviewQuoteCheck): void => void out.push(check);
  for (const list of QUOTE_LISTS) {
    const items = Array.isArray(c[list]) ? (c[list] as unknown[]) : [];
    items.forEach((raw, index) => {
      if (!raw || typeof raw !== 'object') return;
      const item = raw as Json;
      const exhibitId = String(item.exhibit_id ?? '');
      const quote = typeof item.quote === 'string' ? item.quote : '';
      const ex = exhibits.get(exhibitId);
      const path = ex ? String(ex.path ?? '') : '';
      const base = { list, index, exhibitId, quote, atSpan: null as string | null };
      if (!ex) return add({ ...base, ok: false, reason: 'The cited exhibit is not in this case.' });
      if (OWN_TEXT_ROLES.has(String(ex.role ?? '').toLowerCase())) {
        return add({ ...base, ok: false, reason: "Cites the deliverable: the assistant's own text, not a source." });
      }
      if (UNQUOTABLE.test(path)) return add({ ...base, ok: false, reason: 'Cites a .pdf/.docx/.xlsx file; quote the text source instead.' });
      const text = textOf(path);
      if (text === null) return add({ ...base, ok: false, reason: 'The exhibit file is missing from the archive.' });
      const cs = item.char_start;
      const ce = item.char_end;
      if (Number.isInteger(cs) && Number.isInteger(ce)) {
        const atSpan = Array.from(text).slice(cs as number, ce as number).join('');
        return add({
          ...base,
          atSpan,
          ok: atSpan === quote,
          reason: atSpan === quote ? '' : 'The exhibit text at char_start:char_end differs from the quote.',
        });
      }
      const found = quote.length > 0 && text.includes(quote);
      add({ ...base, ok: found, reason: found ? '' : 'The quote is not in the exhibit.' });
    });
  }
  return out;
}

/** True when the case has at least one broken quote. */
export function hasBrokenQuote(checks: readonly ReviewQuoteCheck[] | undefined): boolean {
  return Boolean(checks?.some((q) => !q.ok));
}
