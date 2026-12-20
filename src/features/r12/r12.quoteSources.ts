/**
 * Quotes come from source text (CORPUS-NOTE-20DEC: 42.4% of documents.create citations
 * were not in the exhibit they cite). Every quote in passages[], citations[] and noise[]
 * must be a slice of the cited exhibit's own text, so it may not cite:
 *   - a .pdf, .docx or .xlsx exhibit: its words live in a companion .txt the generator
 *     wrote, not in the file itself; give the source as a text exhibit and cite that;
 *   - the deliverable (role "deliverable" / "output"): that is the assistant's own text.
 * Identical copy in supabase/functions/corpus-upload/r12_quote_sources.ts.
 */
export const UNQUOTABLE_EXTS = new Set(['.pdf', '.docx', '.xlsx']);
export const OWN_TEXT_ROLES = new Set(['deliverable', 'output']);
const QUOTE_LISTS = ['passages', 'citations', 'noise'] as const;

function extOf(p: string): string {
  const name = p.split('/').pop() || '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '';
}

/** Returns the first quote that cites a non-source exhibit, or null. */
export function validateQuoteSources(cid: string, c: Record<string, unknown>): string | null {
  const exhibits = new Map<string, Record<string, unknown>>();
  for (const raw of Array.isArray(c.exhibits) ? c.exhibits : []) {
    if (raw && typeof raw === 'object' && typeof (raw as Record<string, unknown>).exhibit_id === 'string') {
      exhibits.set(((raw as Record<string, unknown>).exhibit_id as string).trim(), raw as Record<string, unknown>);
    }
  }
  for (const key of QUOTE_LISTS) {
    const list = c[key];
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item || typeof item !== 'object') continue;
      const exId = String((item as Record<string, unknown>).exhibit_id ?? '').trim();
      const ex = exhibits.get(exId);
      if (!ex) continue;
      const role = String(ex.role ?? '').trim().toLowerCase();
      if (OWN_TEXT_ROLES.has(role)) {
        return `Case ${cid}: ${key}[${i}] cites "${exId}", the ${role} the assistant writes; quote a source exhibit instead (quote must equal exhibit[char_start:char_end] of a source)`;
      }
      const ext = extOf(String(ex.path ?? ''));
      if (UNQUOTABLE_EXTS.has(ext)) {
        return `Case ${cid}: ${key}[${i}] cites "${exId}" (${ext}); a quote must be a slice of the exhibit's own text, so give the source as a .txt/.md/.csv/.html exhibit and cite that (a ${ext} file's words are only in its companion .txt)`;
      }
    }
  }
  return null;
}
