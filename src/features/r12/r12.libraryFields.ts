/**
 * A page that cases share stands once in library/index.json, and a case may name it by doc_id alone.
 * Writes the source fields of that entry into the exhibit, so that every later rule reads a case that
 * is complete in itself: the replay and the intake contract look only at the case. Never overwrites.
 */
type Rec = Record<string, unknown>;

const FIELDS: [string, string][] = [
  ['source_url', 'source_url'],
  ['licence', 'licence'],
  ['retrieved_at', 'first_public_at'],
];
const filled = (x: unknown): boolean => typeof x === 'string' && x.trim() !== '';

/** The library's documents by doc_id; empty when there is no readable library. */
export function libraryDocsById(members: Map<string, Uint8Array>): Map<string, Rec> {
  const raw = members.get('library/index.json');
  if (!raw) return new Map();
  try {
    const docs = (JSON.parse(new TextDecoder().decode(raw)) as Rec | null)?.documents;
    const named = (Array.isArray(docs) ? docs : []).filter((d): d is Rec => !!d && typeof d === 'object' && filled((d as Rec).doc_id));
    return new Map(named.map((d) => [String(d.doc_id).trim(), d]));
  } catch {
    return new Map(); // The library check reports a broken index with its own message.
  }
}

/** True when a field was added. Invented pages keep what they say. */
export function fillFromLibrary(c: Rec, docs: Map<string, Rec>): boolean {
  let changed = false;
  for (const ex of Array.isArray(c.exhibits) ? (c.exhibits as (Rec | null)[]) : []) {
    const doc = ex && typeof ex === 'object' && ex.invented !== true ? docs.get(String(ex.doc_id ?? '').trim()) : undefined;
    if (!ex || !doc) continue;
    for (const [key, from] of FIELDS) {
      if (filled(ex[key]) || !filled(doc[from])) continue;
      ex[key] = doc[from];
      changed = true;
    }
  }
  return changed;
}
