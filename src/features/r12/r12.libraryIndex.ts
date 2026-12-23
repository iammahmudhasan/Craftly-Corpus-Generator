/**
 * `library/index.json` repeats the SHA-256 of each document. The archive's own manifest has
 * already vouched for the document bytes, so an index hash that differs is only out of date
 * (the text was tidied after the index was written, by the author or by this repair) and is
 * written again. An index kept as `{doc_id: {...}}` becomes `{documents: [...]}`. Missing
 * dates, versions, authors and licences are never filled in: only the author knows them.
 * Identical copy in supabase/functions/corpus-upload/r12_library_index.ts.
 */
export async function repairLibraryIndex(
  members: Map<string, Uint8Array>,
  sha256: (bytes: Uint8Array) => Promise<string>
): Promise<{ path: string; bytes: Uint8Array } | null> {
  const path = ['library/index.json', 'library/manifest.json'].find((p) => members.has(p));
  if (!path) return null;
  let index: unknown;
  try {
    index = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(members.get(path)));
  } catch {
    return null;
  }
  if (!index || typeof index !== 'object') return null;
  let changed = false;
  const box = index as Record<string, unknown>;
  let docs = Array.isArray(index) ? index : Array.isArray(box.documents) ? box.documents : Array.isArray(box.docs) ? box.docs : null;
  if (!docs) {
    const entries = Object.entries(box);
    if (!entries.length || !entries.every(([, d]) => d && typeof d === 'object' && typeof (d as Record<string, unknown>).path === 'string')) return null;
    docs = entries.map(([id, d]) => ({ doc_id: id, ...(d as Record<string, unknown>) }));
    index = { documents: docs };
    changed = true;
  }
  for (const doc of docs as Array<Record<string, unknown> | null>) {
    const file = typeof doc?.path === 'string' ? members.get(doc.path.trim()) : undefined;
    if (!doc || !file || doc.sha256 === undefined) continue;
    const actual = await sha256(file);
    if (doc.sha256 !== actual) {
      doc.sha256 = actual;
      changed = true;
    }
  }
  return changed ? { path, bytes: new TextEncoder().encode(JSON.stringify(index, null, 2) + '\n') } : null;
}
