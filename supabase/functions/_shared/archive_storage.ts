// One door to corpus archives wherever they live. A path recorded in
// public.corpus_r2_objects is served from Cloudflare R2; any other path from the
// Supabase 'corpus-archives' bucket. The methods return the same shapes as
// supabase.storage.from(bucket), so call sites swap one expression.

import { r2Configured, r2Delete, r2Get, r2PutVerified, r2SignedUrl } from './r2_store.ts';

const BUCKET = 'corpus-archives';

type StorageError = { message: string } | null;

/** Who asked for download links, so bulk downloads can be spotted (ops watchdog). */
export interface ArchiveAudit {
  actor: string | null;
  source: string;
}

/** Logs `objects` download links issued to `audit.actor`. Never throws and never blocks a response on failure. */
// deno-lint-ignore no-explicit-any
export async function recordArchiveAccess(supabaseAdmin: any, audit: ArchiveAudit | undefined, objects: number): Promise<void> {
  if (!audit || objects <= 0) return;
  try {
    await supabaseAdmin.from('archive_access_log').insert({ actor: audit.actor, source: audit.source, objects });
  } catch {
    // logging must not break downloads
  }
}

/** Pass `audit` where links go to a caller; internal reads (offload, audits) leave it out. */
// deno-lint-ignore no-explicit-any
export function archiveStorage(supabaseAdmin: any, audit?: ArchiveAudit) {
  const bucket = () => supabaseAdmin.storage.from(BUCKET);

  /** Paths among `paths` whose verified copy is in R2. */
  async function inR2(paths: string[]): Promise<Set<string>> {
    const unique = [...new Set(paths.filter((p) => typeof p === 'string' && p.length > 0))];
    const found = new Set<string>();
    for (let i = 0; i < unique.length; i += 200) {
      const { data, error } = await supabaseAdmin
        .from('corpus_r2_objects')
        .select('name')
        .in('name', unique.slice(i, i + 200));
      if (error) throw new Error(`R2 registry lookup failed: ${error.message}`);
      for (const row of (data ?? []) as { name: string }[]) found.add(row.name);
    }
    if (found.size > 0 && !r2Configured()) throw new Error('Archive is in R2 but R2 is not configured');
    return found;
  }

  return {
    async download(path: string): Promise<{ data: Blob | null; error: StorageError }> {
      try {
        if ((await inR2([path])).has(path)) {
          const bytes = await r2Get(path);
          return bytes ? { data: new Blob([bytes], { type: 'application/zip' }), error: null } : { data: null, error: { message: 'Object not found in R2' } };
        }
      } catch (err) {
        return { data: null, error: { message: err instanceof Error ? err.message : String(err) } };
      }
      return bucket().download(path);
    },

    async createSignedUrl(
      path: string,
      expiresIn: number,
      options?: { download?: string | boolean }
    ): Promise<{ data: { signedUrl: string } | null; error: StorageError }> {
      try {
        if ((await inR2([path])).has(path)) {
          const name = typeof options?.download === 'string' ? options.download : undefined;
          const signedUrl = await r2SignedUrl(path, expiresIn, name);
          await recordArchiveAccess(supabaseAdmin, audit, 1);
          return { data: { signedUrl }, error: null };
        }
      } catch (err) {
        return { data: null, error: { message: err instanceof Error ? err.message : String(err) } };
      }
      const res = options ? await bucket().createSignedUrl(path, expiresIn, options) : await bucket().createSignedUrl(path, expiresIn);
      if (res?.data?.signedUrl) await recordArchiveAccess(supabaseAdmin, audit, 1);
      return res;
    },

    async createSignedUrls(
      paths: string[],
      expiresIn: number
    ): Promise<{ data: { path: string; signedUrl: string | null; error: string | null }[] | null; error: StorageError }> {
      let r2: Set<string>;
      try {
        r2 = await inR2(paths);
      } catch (err) {
        return { data: null, error: { message: err instanceof Error ? err.message : String(err) } };
      }
      const local = paths.filter((p) => !r2.has(p));
      const byPath = new Map<string, { signedUrl: string | null; error: string | null }>();
      if (local.length > 0) {
        const { data, error } = await bucket().createSignedUrls(local, expiresIn);
        if (error) return { data: null, error };
        for (const item of (data ?? []) as { path: string | null; signedUrl: string | null; error: string | null }[]) {
          if (item.path) byPath.set(item.path, { signedUrl: item.signedUrl ?? null, error: item.error ?? null });
        }
      }
      await Promise.all(
        [...r2].map(async (p) => {
          try {
            byPath.set(p, { signedUrl: await r2SignedUrl(p, expiresIn), error: null });
          } catch (err) {
            byPath.set(p, { signedUrl: null, error: err instanceof Error ? err.message : String(err) });
          }
        })
      );
      const data = paths.map((p) => ({ path: p, ...(byPath.get(p) ?? { signedUrl: null, error: 'Not found' }) }));
      await recordArchiveAccess(supabaseAdmin, audit, data.filter((d) => d.signedUrl).length);
      return { data, error: null };
    },

    /** Removes from both stores; an R2 object leaves the registry only once R2 confirms. */
    async remove(paths: string[]): Promise<{ data: { name: string }[] | null; error: StorageError }> {
      let r2: Set<string>;
      try {
        r2 = await inR2(paths);
      } catch (err) {
        return { data: null, error: { message: err instanceof Error ? err.message : String(err) } };
      }
      const removed = new Set<string>();
      for (const p of r2) {
        if (await r2Delete(p).catch(() => false)) {
          const { error } = await supabaseAdmin.from('corpus_r2_objects').delete().eq('name', p);
          if (!error) removed.add(p);
        }
      }
      const { data, error } = await bucket().remove(paths);
      for (const item of (data ?? []) as { name: string }[]) removed.add(item.name);
      if (error && removed.size === 0) return { data: null, error };
      return { data: [...removed].map((name) => ({ name })), error: null };
    },

    /** Replaces an archive in place (upsert), keeping it in whichever store holds it. */
    async upload(
      path: string,
      bytes: Uint8Array<ArrayBuffer>,
      options: { contentType?: string; upsert?: boolean }
    ): Promise<{ data: { path: string } | null; error: StorageError }> {
      let isR2 = false;
      try {
        isR2 = (await inR2([path])).has(path);
      } catch (err) {
        return { data: null, error: { message: err instanceof Error ? err.message : String(err) } };
      }
      if (!isR2) return bucket().upload(path, bytes, options);
      if (!options.upsert) return { data: null, error: { message: 'The resource already exists' } };
      const put = await r2PutVerified(path, bytes);
      if (!put.ok) return { data: null, error: { message: `R2 upload failed: ${put.error}` } };
      const { error } = await supabaseAdmin
        .from('corpus_r2_objects')
        .update({ size_bytes: bytes.byteLength, sha256: put.sha256, stored_at: new Date().toISOString() })
        .eq('name', path);
      return error ? { data: null, error: { message: error.message } } : { data: { path }, error: null };
    },
  };
}
