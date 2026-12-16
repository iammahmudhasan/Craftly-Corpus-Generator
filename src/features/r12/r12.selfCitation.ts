/**
 * Self-citation guard (CORPUS-NOTE-16DEC): citations, passages and noise must quote a
 * source exhibit, never what the assistant itself wrote (e.g. a documents.create case
 * citing its own slide title "স্লাইড ১: …").
 */
const SLIDE_LABEL_RE = /(?:Slide|স্লাইড)\s*[-#:.]?\s*[\d০-৯]+/i;
const SPAN_KEYS = ['citations', 'passages', 'noise'] as const;

/** Exhibit ids explicitly marked as the assistant's deliverable. */
export function collectDeliverableExhibitIds(exhibits: unknown): Set<string> {
  const out = new Set<string>();
  if (!Array.isArray(exhibits)) return out;
  for (const raw of exhibits) {
    if (!raw || typeof raw !== 'object') continue;
    const ex = raw as Record<string, unknown>;
    const exId = typeof ex.exhibit_id === 'string' ? ex.exhibit_id.trim() : '';
    if (
      exId &&
      (ex.role === 'deliverable' ||
        ex.source_role === 'deliverable' ||
        ex.kind === 'deliverable' ||
        ex.is_deliverable === true)
    ) {
      out.add(exId);
    }
  }
  return out;
}

function pushStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 8 || value === null || value === undefined) return;
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const v of value) pushStrings(v, out, depth + 1);
  } else if (typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) pushStrings(v, out, depth + 1);
  }
}

/** Everything the assistant authored: its messages, its tool-call arguments and the answer. */
export function collectAssistantAuthoredText(c: Record<string, unknown>): string {
  const parts: string[] = [];
  if (Array.isArray(c.messages)) {
    for (const raw of c.messages) {
      if (!raw || typeof raw !== 'object') continue;
      const m = raw as Record<string, unknown>;
      if (m.role !== 'assistant') continue;
      if (typeof m.content === 'string') parts.push(m.content);
      if (Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls) {
          if (tc && typeof tc === 'object') pushStrings((tc as Record<string, unknown>).arguments, parts);
        }
      }
    }
  }
  pushStrings(c.answer, parts);
  return parts.join('\n');
}

/** Returns an error when a span cites a deliverable or quotes a slide heading the assistant wrote. */
export function findSelfCitationError(
  cid: string,
  c: Record<string, unknown>,
  deliverableExIds: Set<string>
): string | null {
  let authored: string | null = null;
  for (const key of SPAN_KEYS) {
    const arr = c[key];
    if (!Array.isArray(arr)) continue;
    for (let i = 0; i < arr.length; i++) {
      const item = arr[i];
      if (!item || typeof item !== 'object') continue;
      const span = item as Record<string, unknown>;
      const exId = typeof span.exhibit_id === 'string' ? span.exhibit_id.trim() : '';
      if (exId && deliverableExIds.has(exId)) {
        return `Case ${cid}: ${key}[${i}] cites deliverable "${exId}" (the assistant's own output); cite a source exhibit instead`;
      }
      const quote = typeof span.quote === 'string' ? span.quote : '';
      if (!quote || !SLIDE_LABEL_RE.test(quote)) continue;
      authored ??= collectAssistantAuthoredText(c);
      for (const line of quote.split('\n')) {
        const heading = line.trim();
        if (heading && SLIDE_LABEL_RE.test(heading) && authored.includes(heading)) {
          return `Case ${cid}: ${key}[${i}] quotes the assistant's own slide heading "${heading.slice(0, 80)}"; a citation must point to source text in an exhibit, not to what the assistant wrote`;
        }
      }
    }
  }
  return null;
}
