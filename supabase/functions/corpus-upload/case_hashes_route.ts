// POST ?action=case_hashes {after?, limit?} -> {hashes: string[], next_after: string | null}
//
// The server's case hashes (corpus_case_hashes), a page at a time, for the batch gate's
// repeat check before upload (`craftly.mjs --case-hashes FILE`). A hash is the sha256 of a
// case's visible content and reveals nothing of the case, so upload-only keys may call it.
import { type RouteContext } from './route_context.ts';
import { jsonResponse } from './upload_http.ts';

export const CASE_HASH_PAGE = 20000;

export async function handleCaseHashes(ctx: RouteContext): Promise<Response> {
  const { req, supabaseAdmin } = ctx;
  let after: string | null = null;
  let limit = CASE_HASH_PAGE;
  try {
    const text = (await req.text()).trim();
    const body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (body.after !== undefined && body.after !== null) {
      if (!/^-?\d{1,19}$/.test(String(body.after))) return jsonResponse({ error: 'after must be the next_after value of the previous page.' }, 400);
      after = String(body.after);
    }
    if (body.limit !== undefined) limit = Math.max(1, Math.min(CASE_HASH_PAGE, Number(body.limit) || CASE_HASH_PAGE));
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }
  const { data, error } = await supabaseAdmin.rpc('export_case_hashes', { p_after: after, p_limit: limit });
  if (error) return jsonResponse({ error: `Could not read case hashes: ${error.message}` }, 500);
  const row = (data ?? {}) as { hashes?: string; next_after?: string | number | null };
  const hashes = String(row.hashes ?? '').split('\n').filter((h) => /^[0-9a-f]{64}$/.test(h));
  const next = row.next_after === null || row.next_after === undefined ? null : String(row.next_after);
  return jsonResponse({ hashes, next_after: next });
}
