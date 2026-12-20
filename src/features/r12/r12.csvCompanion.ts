/**
 * CSV companion guard (CORPUS-NOTE-20DEC): a .csv exhibit is quoted as the CSV text
 * itself. Contributors used to ship a companion .txt written as separate prose (new
 * titles, renamed columns), so citations matched the companion and missed the data.
 * A companion stays optional, but when present it must be the CSV text unchanged.
 * Identical copy in supabase/functions/corpus-upload/r12_csv_companion.ts.
 */
function normalizeLines(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
}

/** Returns an error when a .csv exhibit has a companion .txt that is not its own text. */
export function csvCompanionError(
  cid: string,
  exId: string,
  exPath: string,
  textPath: unknown,
  allowedPrefix: string,
  csvText: string,
  members: Map<string, Uint8Array>
): string | null {
  const declared = typeof textPath === 'string' ? textPath.trim() : '';
  const candidates = [declared, exPath.replace(/\.[^.]+$/, '.txt'), `${exPath}.txt`];
  const companion = candidates.find((p) => p && p !== exPath && p.startsWith(allowedPrefix) && members.has(p));
  if (!companion) return null;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(members.get(companion)!);
  } catch {
    return `Case ${cid}: companion file "${companion}" is not valid UTF-8`;
  }
  if (normalizeLines(text) === normalizeLines(csvText)) return null;
  return (
    `Case ${cid}: exhibit "${exId}" is a .csv, which is quoted as the CSV text itself, but its companion ` +
    `"${companion}" holds different text; drop the companion (or make it identical to the CSV) and quote CSV rows ` +
    `exactly, e.g. "Q3,baseline_load,93,kWh"`
  );
}
