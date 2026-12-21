// Intake repeat keys (rule D1 of static-suite/intake_check.py; migration intake_hashes).
//
// POST ?action=intake_hashes {after?, limit?} -> {hashes: string[], next_after: string | null}
//   The keys a page at a time, for `craftly.mjs --intake-hashes FILE`. A key is 16 hex digits
//   of a sha1 and reveals nothing of the case, so upload-only keys may call it.
// POST ?action=intake_hash_sweep (cron `intake-hash-sweep`, recovery secret)
//   Reads up to SWEEP_BATCH new r12 archives (from 11415 on) and records their keys.
import { archiveStorage } from '../_shared/archive_storage.ts';
import { intakeHashesOfCasesJsonl } from './intake_hash.ts';
import { type RouteContext } from './route_context.ts';
import { readZipMembers } from './static_worker.ts';
import { jsonResponse } from './upload_http.ts';

export const INTAKE_HASH_PAGE = 50000;
const SWEEP_BATCH = 10;
const SWEEP_BUDGET_MS = 60_000;
const SWEEP_MAX_BYTES = 64 << 20;

export async function handleIntakeHashes(ctx: RouteContext): Promise<Response> {
  const { req, supabaseAdmin } = ctx;
  let after: string | null = null;
  let limit = INTAKE_HASH_PAGE;
  try {
    const text = (await req.text()).trim();
    const body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (body.after !== undefined && body.after !== null) {
      if (!/^[0-9a-f]{16}$/.test(String(body.after))) return jsonResponse({ error: 'after must be the next_after value of the previous page.' }, 400);
      after = String(body.after);
    }
    if (body.limit !== undefined) limit = Math.max(1, Math.min(INTAKE_HASH_PAGE, Number(body.limit) || INTAKE_HASH_PAGE));
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }
  const { data, error } = await supabaseAdmin.rpc('export_intake_hashes', { p_after: after, p_limit: limit });
  if (error) return jsonResponse({ error: `Could not read intake hashes: ${error.message}` }, 500);
  const row = (data ?? {}) as { hashes?: string; next_after?: string | null };
  const hashes = String(row.hashes ?? '').split('\n').filter((h) => /^[0-9a-f]{16}$/.test(h));
  return jsonResponse({ hashes, next_after: row.next_after ?? null });
}

/** cases.jsonl at the root or under one wrapper folder. */
export function casesJsonlOf(members: Map<string, Uint8Array>): Uint8Array | null {
  const root = members.get('cases.jsonl');
  if (root) return root;
  const nested = [...members.keys()].filter((k) => /^[^/]+\/cases\.jsonl$/.test(k));
  return nested.length === 1 ? members.get(nested[0]) ?? null : null;
}

// deno-lint-ignore no-explicit-any
export async function sweepIntakeHashes(admin: any): Promise<Record<string, unknown>> {
  const started = Date.now();
  const { data, error } = await admin.rpc('list_uploads_for_intake_hashes', { p_limit: SWEEP_BATCH });
  if (error) return { ok: false, error: error.message };
  let archives = 0, keys = 0, failed = 0;
  for (const row of (data ?? []) as { id: string; storage_path: string }[]) {
    if (Date.now() - started > SWEEP_BUDGET_MS) break;
    let hashes: string[] = [];
    let err: string | null = null;
    try {
      const { data: blob, error: dlErr } = await archiveStorage(admin).download(row.storage_path);
      if (dlErr || !blob) throw new Error(`download failed: ${dlErr?.message ?? 'object missing'}`);
      // Only cases.jsonl is needed: r12.5-intake archives have no V21 MANIFEST.json root.
      const { members } = await readZipMembers(new Uint8Array(await blob.arrayBuffer()), SWEEP_MAX_BYTES, { requireV21Roots: false });
      const jsonl = casesJsonlOf(members);
      if (!jsonl) throw new Error('archive has no cases.jsonl');
      hashes = await intakeHashesOfCasesJsonl(new TextDecoder().decode(jsonl));
    } catch (e) {
      err = e instanceof Error ? e.message : String(e);
      failed += 1;
    }
    const { data: added } = await admin.rpc('record_intake_hashes', { p_upload_id: row.id, p_hashes: hashes, p_error: err });
    archives += 1;
    keys += Number(added ?? 0);
  }
  return { ok: true, archives, keys_added: keys, failed };
}
