// Exhibit visibility repair (R12.5): a page fetched with web.fetch is not on screen before the
// fetch, so its first_visible_turn becomes null; a missing value on a doc.read target becomes
// the turn of its first read. Shared byte for byte with the edge copy (r12_visibility.ts).

type Rec = Record<string, unknown>;
const normUrl = (u: unknown): string => (typeof u === 'string' ? u.trim().replace(/\/+$/, '').toLowerCase() : '');

/** Rewrites first_visible_turn in place; returns true when anything changed. */
export function normalizeExhibitVisibility(c: Rec): boolean {
  if (!Array.isArray(c.exhibits) || !Array.isArray(c.messages)) return false;
  const msgs = c.messages as Rec[];
  const userTurns = Math.max(1, msgs.filter((m) => m && m.role === 'user').length);
  const uaUserPrefix: number[] = [];
  const fetchedUrls = new Set<string>();
  const firstRead = new Map<string, number>();
  let uSeen = 0;
  for (const m of msgs) {
    if (!m || typeof m !== 'object') continue;
    if (m.role === 'user') {
      uSeen += 1;
      uaUserPrefix.push(uSeen);
    } else if (m.role === 'assistant') {
      uaUserPrefix.push(Math.max(1, uSeen));
      for (const tc of Array.isArray(m.tool_calls) ? (m.tool_calls as Rec[]) : []) {
        const args = (tc && typeof tc.arguments === 'object' && tc.arguments ? tc.arguments : {}) as Rec;
        if (tc?.name === 'web.fetch') fetchedUrls.add(normUrl(args.url));
        if (tc?.name === 'doc.read' && typeof args.exhibit_id === 'string') {
          const id = args.exhibit_id.trim();
          if (!firstRead.has(id)) firstRead.set(id, Math.max(1, uSeen));
        }
      }
    }
  }
  let changed = false;
  const set = (ex: Rec, v: number | null) => {
    if (ex.first_visible_turn !== v) {
      ex.first_visible_turn = v;
      changed = true;
    }
  };
  for (const rawEx of c.exhibits) {
    if (!rawEx || typeof rawEx !== 'object' || Array.isArray(rawEx)) continue;
    const ex = rawEx as Rec;
    const fvt = ex.first_visible_turn;
    const url = normUrl(ex.source_url);
    const readAt = firstRead.get(typeof ex.exhibit_id === 'string' ? ex.exhibit_id.trim() : '');
    if (url && fetchedUrls.has(url) && readAt === undefined) set(ex, null);
    else if (typeof fvt !== 'number' || !Number.isInteger(fvt)) set(ex, readAt ?? (fvt === null ? null : 1));
    else if (fvt < 1) set(ex, 1);
    else if (fvt > userTurns) {
      const mapped = fvt <= uaUserPrefix.length ? uaUserPrefix[fvt - 1] : userTurns;
      set(ex, Math.max(1, Math.min(userTurns, mapped)));
    }
  }
  return changed;
}
