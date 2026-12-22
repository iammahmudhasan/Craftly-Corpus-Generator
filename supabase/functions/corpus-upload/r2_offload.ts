// Moves finalized corpus archives from Supabase Storage to Cloudflare R2.
// Order per archive: download from Supabase, check size and SHA-256 against the
// row, PUT to R2 (R2 rejects bytes that do not match the SHA-256), HEAD-verify,
// record the copy and flip the row to R2 in one RPC, then delete the Supabase
// copy. A failure at any step leaves the archive readable where it was.

import { sha256Hex } from '../_shared/r2_sigv4.ts';
import { r2Configured, r2PutVerified } from '../_shared/r2_store.ts';
import { sweepSupabaseStorage } from './storage_sweep.ts';

const BUCKET = 'corpus-archives';
const TIME_BUDGET_MS = 110_000;
// The cron runs every minute (upload_load_safety); a scheduled run stops starting new
// work after 40 s so two runs do not overlap. An archive reaches R2 about a minute
// after it is finalized, long before Supabase Storage can fill.
const SCHEDULED_BUDGET_MS = 40_000;

interface Candidate {
  id: string;
  storage_path: string;
  file_size_bytes: number | null;
  sha256: string | null;
}

export interface OffloadItemResult {
  upload_id: string;
  storage_path: string;
  ok: boolean;
  reason?: string;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

// deno-lint-ignore no-explicit-any
async function removeRedundantCopies(supabaseAdmin: any, limit: number): Promise<{ removed: number; error?: string }> {
  const { data, error } = await supabaseAdmin.rpc('list_r2_redundant_supabase_copies', { p_limit: limit });
  if (error) return { removed: 0, error: error.message };
  const names = ((data ?? []) as { name: string }[]).map((r) => r.name);
  let removed = 0;
  for (let i = 0; i < names.length; i += 100) {
    const res = await supabaseAdmin.storage.from(BUCKET).remove(names.slice(i, i + 100));
    removed += Array.isArray(res?.data) ? res.data.length : 0;
  }
  return { removed };
}

// API uploads stage under <user>/.staged_commit_*; a commit that failed before the
// classifyCommitError fix left that copy behind. Scheduled runs remove such copies once
// they are a day old and no row points at them (the RPC checks rows, staging and the
// legacy index; the in() query re-checks rows just before the delete).
// Real names end in the part number (`.staged_commit_<uuid>_0`), not `.zip`.
const STAGED_COMMIT_RE = /^[0-9a-f-]{36}\/\.staged_commit_[^/]+$/;
const ORPHAN_MIN_AGE_MINUTES = 24 * 60;
const HOUSEKEEPING_EVERY_MINUTES = 10;

// deno-lint-ignore no-explicit-any
async function pruneStagedCommitOrphans(supabaseAdmin: any): Promise<{ removed: number; error?: string }> {
  const { data, error } = await supabaseAdmin.rpc('list_orphaned_corpus_storage_objects', {
    p_limit: 200,
    p_min_age_minutes: ORPHAN_MIN_AGE_MINUTES,
  });
  if (error) return { removed: 0, error: error.message };
  const objects = ((data ?? {}) as { objects?: { storage_path?: string }[] }).objects ?? [];
  const paths = objects.map((o) => String(o?.storage_path ?? '')).filter((p) => STAGED_COMMIT_RE.test(p));
  if (paths.length === 0) return { removed: 0 };
  const { data: refs, error: refErr } = await supabaseAdmin.from('corpus_uploads').select('storage_path').in('storage_path', paths);
  if (refErr) return { removed: 0, error: refErr.message };
  const referenced = new Set(((refs ?? []) as { storage_path?: string }[]).map((r) => String(r.storage_path ?? '')));
  const safe = paths.filter((p) => !referenced.has(p));
  if (safe.length === 0) return { removed: 0 };
  const res = await supabaseAdmin.storage.from(BUCKET).remove(safe);
  if (res?.error) return { removed: 0, error: res.error.message };
  return { removed: Array.isArray(res?.data) ? res.data.length : safe.length };
}

/**
 * body: { dry_run?: boolean (default true for admin calls), limit?: 1..500,
 *         concurrency?: 1..8, min_age_minutes?: 1..10080 }
 * Scheduled runs pass dry_run=false and move archives a minute old, 500 at a time.
 */
// deno-lint-ignore no-explicit-any
export async function handleOffloadArchivesToR2(supabaseAdmin: any, body: Record<string, unknown>, scheduled: boolean, minute = new Date().getUTCMinutes()) {
  const started = Date.now();
  if (!r2Configured()) return { ok: false, error: 'R2 is not configured' };
  const dryRun = scheduled ? false : body.dry_run !== false;
  const limit = clampInt(body.limit, 1, 500, scheduled ? 500 : 20);
  const concurrency = clampInt(body.concurrency, 1, 8, scheduled ? 8 : 4);
  const minAgeMinutes = clampInt(body.min_age_minutes, 1, 10080, scheduled ? 1 : 30);
  const budgetMs = scheduled ? SCHEDULED_BUDGET_MS : TIME_BUDGET_MS;

  const { data: rows, error } = await supabaseAdmin.rpc('list_r2_offload_candidates', {
    p_limit: limit,
    p_min_age: `${minAgeMinutes} minutes`,
  });
  if (error) return { ok: false, error: `candidate listing failed: ${error.message}` };
  const candidates = (rows ?? []) as Candidate[];

  const results: OffloadItemResult[] = [];
  const verified: { upload_id: string; storage_path: string; size_bytes: number; sha256: string }[] = [];
  let cursor = 0;
  let bytesCopied = 0;

  const worker = async () => {
    while (cursor < candidates.length) {
      if (Date.now() - started > budgetMs) return;
      const c = candidates[cursor++];
      const base = { upload_id: c.id, storage_path: c.storage_path };
      try {
        const { data: blob, error: dlErr } = await supabaseAdmin.storage.from(BUCKET).download(c.storage_path);
        if (dlErr || !blob) {
          results.push({ ...base, ok: false, reason: `download failed: ${dlErr?.message ?? 'no data'}` });
          continue;
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (Number(c.file_size_bytes) > 0 && bytes.byteLength !== Number(c.file_size_bytes)) {
          results.push({ ...base, ok: false, reason: `size differs from row (${bytes.byteLength} vs ${c.file_size_bytes})` });
          continue;
        }
        const sha = await sha256Hex(bytes);
        if (c.sha256 && /^[0-9a-f]{64}$/.test(c.sha256) && c.sha256 !== sha) {
          results.push({ ...base, ok: false, reason: 'stored bytes do not match the row sha256' });
          continue;
        }
        if (dryRun) {
          results.push({ ...base, ok: true, reason: 'dry_run: verified locally, not copied' });
          continue;
        }
        const put = await r2PutVerified(c.storage_path, bytes);
        if (!put.ok || put.sha256 !== sha) {
          results.push({ ...base, ok: false, reason: `r2 copy failed: ${put.error ?? 'checksum changed'}` });
          continue;
        }
        bytesCopied += bytes.byteLength;
        verified.push({ upload_id: c.id, storage_path: c.storage_path, size_bytes: bytes.byteLength, sha256: sha });
      } catch (err) {
        results.push({ ...base, ok: false, reason: err instanceof Error ? err.message : String(err) });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(candidates.length, 1)) }, worker));

  let marked = 0;
  const switched: string[] = [];
  if (verified.length > 0) {
    const { data: markRes, error: markErr } = await supabaseAdmin.rpc('mark_corpus_uploads_in_r2', { p_items: verified });
    if (markErr) {
      // R2 holds verified copies but the rows still read from Supabase: nothing is lost,
      // the next run re-copies (idempotent PUT) and marks again.
      for (const v of verified) results.push({ upload_id: v.upload_id, storage_path: v.storage_path, ok: false, reason: `mark failed: ${markErr.message}` });
    } else {
      const byId = new Map(verified.map((v) => [v.upload_id, v]));
      for (const r of (markRes ?? []) as { upload_id: string; ok: boolean; reason?: string }[]) {
        const v = byId.get(String(r.upload_id));
        if (!v) continue;
        if (r.ok) {
          marked++;
          switched.push(v.storage_path);
          results.push({ upload_id: v.upload_id, storage_path: v.storage_path, ok: true });
        } else {
          results.push({ upload_id: v.upload_id, storage_path: v.storage_path, ok: false, reason: `not switched: ${r.reason}` });
        }
      }
    }
  }

  // The listings below scan storage. An idle minute skips them; every tenth minute runs them all.
  const housekeeping = !scheduled || minute % HOUSEKEEPING_EVERY_MINUTES === 0;
  // Supabase copies go only after their rows read from R2; the RPC lists exactly those.
  const cleanup = dryRun || (switched.length === 0 && !housekeeping) ? { removed: 0 } : await removeRedundantCopies(supabaseAdmin, Math.max(200, switched.length));
  const orphans = scheduled && housekeeping ? await pruneStagedCommitOrphans(supabaseAdmin) : { removed: 0 };
  const sweep = scheduled && housekeeping ? await sweepSupabaseStorage(supabaseAdmin, started + budgetMs + 10_000) : null;
  // Fresh storage reading for the upload capacity gate (upload_capacity).
  if (scheduled) await supabaseAdmin.rpc('refresh_upload_capacity').then(() => null, () => null);

  const { count: remaining } = await supabaseAdmin
    .from('corpus_uploads')
    .select('id', { count: 'exact', head: true })
    .eq('storage_provider', 'supabase');

  const failures = results.filter((r) => !r.ok);
  return {
    ok: failures.length === 0,
    dry_run: dryRun,
    candidates: candidates.length,
    processed: results.length,
    moved: marked,
    bytes_copied: bytesCopied,
    supabase_copies_removed: cleanup.removed,
    cleanup_error: 'error' in cleanup ? cleanup.error : undefined,
    staged_orphans_removed: orphans.removed,
    orphan_error: 'error' in orphans ? orphans.error : undefined,
    storage_sweep: sweep,
    failed: failures.length,
    failures: failures.slice(0, 50),
    remaining_in_supabase: remaining ?? null,
    ms: Date.now() - started,
    ...(dryRun ? { sample: results.slice(0, 5) } : {}),
  };
}
