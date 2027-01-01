// An API upload already has the archive's bytes in memory, so it stores the R2 copy itself.
// Otherwise the offload job downloads the archive from Supabase Storage a minute later, and
// every download counts toward the Supabase egress quota (docs/decisions/0011).
// Best effort: on any failure the row still reads from Supabase and the offload job moves it.
import { r2Configured, r2PutVerified } from '../_shared/r2_store.ts';

// deno-lint-ignore no-explicit-any
export async function copyUploadToR2(admin: any, uploadId: string, storagePath: string, bytes: Uint8Array<ArrayBuffer>): Promise<boolean> {
  try {
    if (!r2Configured()) return false;
    const put = await r2PutVerified(storagePath, bytes);
    if (!put.ok) throw new Error(put.error ?? 'put failed');
    // Checks path, size and SHA-256 against the row before it switches the row to R2.
    const { data, error } = await admin.rpc('mark_corpus_uploads_in_r2', {
      p_items: [{ upload_id: uploadId, storage_path: storagePath, size_bytes: bytes.byteLength, sha256: put.sha256 }],
    });
    if (error) throw new Error(error.message);
    const mark = (data ?? [])[0] as { ok?: boolean; reason?: string } | undefined;
    if (mark?.ok !== true) throw new Error(`not switched: ${mark?.reason ?? 'no result'}`);
    return true;
  } catch (err) {
    console.warn('[corpus-upload] direct R2 copy skipped:', err instanceof Error ? err.message : String(err));
    return false;
  }
}

/** Runs after the answer has been sent where the runtime allows it. */
export async function afterResponse(work: Promise<unknown>): Promise<void> {
  // deno-lint-ignore no-explicit-any
  const runtime = (globalThis as any).EdgeRuntime;
  if (typeof runtime?.waitUntil === 'function') runtime.waitUntil(work);
  else await work;
}
