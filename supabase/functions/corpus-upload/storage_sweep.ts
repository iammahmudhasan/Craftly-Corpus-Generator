// Keeps Supabase Storage from filling (upload_load_safety migration, section 5).
// corpus-staging: every object older than an hour is copied to R2 under
// staging-archive/<name>, the copy is verified by SHA-256, and only then is the
// Supabase object removed, so nothing is lost. corpus-archives pending/: a signed CLI
// upload that never committed is removed after a day (it was never a corpus archive).

import { r2PutVerified } from '../_shared/r2_store.ts';

export const STAGING_ARCHIVE_PREFIX = 'staging-archive/';

export interface SweepResult {
  staging_archived: number;
  staging_failed: number;
  pending_removed: number;
  error?: string;
}

// deno-lint-ignore no-explicit-any
async function listSweep(supabaseAdmin: any, kind: 'staging' | 'pending', limit: number): Promise<string[]> {
  const { data, error } = await supabaseAdmin.rpc('list_storage_sweep_objects', { p_kind: kind, p_limit: limit });
  if (error) throw new Error(`${kind} listing failed: ${error.message}`);
  return ((data ?? []) as { name: string }[]).map((r) => String(r.name)).filter(Boolean);
}

/** One sweep pass, bounded by deadline (epoch ms). Safe to run every minute. */
// deno-lint-ignore no-explicit-any
export async function sweepSupabaseStorage(supabaseAdmin: any, deadline: number, concurrency = 6): Promise<SweepResult> {
  const out: SweepResult = { staging_archived: 0, staging_failed: 0, pending_removed: 0 };
  try {
    const staging = Date.now() < deadline ? await listSweep(supabaseAdmin, 'staging', 200) : [];
    const done: string[] = [];
    let cursor = 0;
    const worker = async () => {
      while (cursor < staging.length && Date.now() < deadline) {
        const name = staging[cursor++];
        try {
          const { data: blob, error } = await supabaseAdmin.storage.from('corpus-staging').download(name);
          if (error || !blob) { out.staging_failed++; continue; }
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const put = await r2PutVerified(`${STAGING_ARCHIVE_PREFIX}${name}`, bytes);
          if (!put.ok) { out.staging_failed++; continue; }
          done.push(name);
        } catch {
          out.staging_failed++;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(staging.length, 1)) }, worker));
    for (let i = 0; i < done.length; i += 100) {
      const res = await supabaseAdmin.storage.from('corpus-staging').remove(done.slice(i, i + 100));
      if (!res?.error) out.staging_archived += Array.isArray(res?.data) ? res.data.length : done.slice(i, i + 100).length;
    }

    if (Date.now() < deadline) {
      const pending = await listSweep(supabaseAdmin, 'pending', 200);
      for (let i = 0; i < pending.length; i += 100) {
        const res = await supabaseAdmin.storage.from('corpus-archives').remove(pending.slice(i, i + 100));
        if (!res?.error) out.pending_removed += Array.isArray(res?.data) ? res.data.length : 0;
      }
    }
  } catch (err) {
    out.error = err instanceof Error ? err.message : String(err);
  }
  return out;
}
