// Keeps Supabase Storage from filling (upload_load_safety migration, section 5).
// corpus-staging: every object older than an hour is copied to R2 under
// staging-archive/<name>, the copy is verified by SHA-256, and only then is the
// Supabase object removed, so nothing is lost. corpus-archives pending/: a signed CLI
// upload that never committed is removed after a day (it was never a corpus archive).
// corpus-archives .staging_: what staged recovery settled (ADR 0058) goes the same way as
// corpus-staging; a committed upload still under a staging name gets its serial name.

import { r2PutVerified } from '../_shared/r2_store.ts';
import { finalizeForRecovery } from './status_adapters.ts';

const ARCHIVES = 'corpus-archives';
export const STAGING_ARCHIVE_PREFIX = 'staging-archive/';

export interface SweepResult {
  staging_archived: number;
  staging_failed: number;
  settled_archived: number;
  uploads_finished: number;
  pending_removed: number;
  error?: string;
}

// deno-lint-ignore no-explicit-any
async function listSweep(supabaseAdmin: any, kind: 'staging' | 'pending' | 'settled', limit: number): Promise<string[]> {
  const { data, error } = await supabaseAdmin.rpc('list_storage_sweep_objects', { p_kind: kind, p_limit: limit });
  if (error) throw new Error(`${kind} listing failed: ${error.message}`);
  return ((data ?? []) as { name: string }[]).map((r) => String(r.name)).filter(Boolean);
}

/** Copies objects to R2, verified, and only then removes them from Supabase. */
// deno-lint-ignore no-explicit-any
async function archiveThenRemove(supabaseAdmin: any, bucket: string, names: string[], deadline: number, concurrency: number) {
  const done: string[] = [];
  let failed = 0;
  let removed = 0;
  let cursor = 0;
  const worker = async () => {
    while (cursor < names.length && Date.now() < deadline) {
      const name = names[cursor++];
      try {
        const { data: blob, error } = await supabaseAdmin.storage.from(bucket).download(name);
        if (error || !blob) { failed++; continue; }
        const put = await r2PutVerified(`${STAGING_ARCHIVE_PREFIX}${name}`, new Uint8Array(await blob.arrayBuffer()));
        if (!put.ok) { failed++; continue; }
        done.push(name);
      } catch {
        failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(names.length, 1)) }, worker));
  for (let i = 0; i < done.length; i += 100) {
    let chunk = done.slice(i, i + 100);
    if (bucket === ARCHIVES) chunk = await unreferenced(supabaseAdmin, chunk);
    if (chunk.length === 0) continue;
    const res = await supabaseAdmin.storage.from(bucket).remove(chunk);
    if (!res?.error) removed += Array.isArray(res?.data) ? res.data.length : chunk.length;
  }
  return { removed, failed };
}

/** The paths no upload row points at: a member may have sent the same file again meanwhile. */
// deno-lint-ignore no-explicit-any
async function unreferenced(supabaseAdmin: any, paths: string[]): Promise<string[]> {
  const { data, error } = await supabaseAdmin.from('corpus_uploads').select('storage_path').in('storage_path', paths);
  if (error) return [];
  const used = new Set(((data ?? []) as { storage_path?: string }[]).map((r) => r.storage_path));
  return paths.filter((p) => !used.has(p));
}

/** Gives committed uploads their serial file name when the request that should have done it died. */
// deno-lint-ignore no-explicit-any
async function finishUploads(supabaseAdmin: any, finalize: (uploadId: string) => Promise<{ ok: boolean }>): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from('corpus_uploads')
    .select('id')
    .eq('storage_provider', 'supabase')
    .like('storage_path', '%/.stag%')
    .neq('status', 'failed')
    .lt('created_at', new Date(Date.now() - 30 * 60_000).toISOString())
    .limit(20);
  if (error) throw new Error(`unfinished listing failed: ${error.message}`);
  let finished = 0;
  for (const row of (data ?? []) as { id: string }[]) {
    if ((await finalize(row.id).catch(() => ({ ok: false }))).ok) finished++;
  }
  return finished;
}

/** One sweep pass, bounded by deadline (epoch ms). Safe to run every minute. */
// deno-lint-ignore no-explicit-any
export async function sweepSupabaseStorage(supabaseAdmin: any, deadline: number, concurrency = 6): Promise<SweepResult> {
  const out: SweepResult = { staging_archived: 0, staging_failed: 0, settled_archived: 0, uploads_finished: 0, pending_removed: 0 };
  try {
    if (Date.now() < deadline) {
      const res = await archiveThenRemove(supabaseAdmin, 'corpus-staging', await listSweep(supabaseAdmin, 'staging', 200), deadline, concurrency);
      out.staging_archived = res.removed;
      out.staging_failed = res.failed;
    }
    if (Date.now() < deadline) {
      const res = await archiveThenRemove(supabaseAdmin, ARCHIVES, await listSweep(supabaseAdmin, 'settled', 200), deadline, concurrency);
      out.settled_archived = res.removed;
      out.staging_failed += res.failed;
    }
    if (Date.now() < deadline) out.uploads_finished = await finishUploads(supabaseAdmin, finalizeForRecovery(supabaseAdmin));
    if (Date.now() < deadline) {
      const pending = await listSweep(supabaseAdmin, 'pending', 200);
      for (let i = 0; i < pending.length; i += 100) {
        const res = await supabaseAdmin.storage.from(ARCHIVES).remove(pending.slice(i, i + 100));
        if (!res?.error) out.pending_removed += Array.isArray(res?.data) ? res.data.length : 0;
      }
    }
  } catch (err) {
    out.error = err instanceof Error ? err.message : String(err);
  }
  return out;
}
