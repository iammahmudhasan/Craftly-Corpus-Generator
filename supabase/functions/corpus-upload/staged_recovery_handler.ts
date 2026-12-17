import { computeZipContentSha256, sha256Hex } from './static_worker.ts';
import { isR12ArchiveBytes, R12_FORMAT_VERSION, readArchiveIdentity, screenR12Archive } from './r12_worker.ts';
import {
  clampRecoveryOptions,
  recoverStagedUploads,
  type RecoverableObject,
  type StagedRecoveryAdapter,
  type StagedRecoverySummary,
} from './staged_recovery.ts';

const MAX_RECOVERY_BYTES = 5 * 1024 * 1024;

/** Supabase-backed adapter for staged-upload recovery (service role). */
export function createStagedRecoveryAdapter(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  finalize: StagedRecoveryAdapter['finalize']
): StagedRecoveryAdapter {
  return {
    async listRecoverable(minAgeMinutes, limit, recheck) {
      const { data, error } = await supabaseAdmin.rpc('list_recoverable_staged_uploads', {
        p_min_age_minutes: minAgeMinutes,
        p_limit: limit,
        p_include_needs_attention: recheck,
      });
      if (error) throw new Error(error.message || 'Listing staged uploads failed');
      return (data ?? []) as RecoverableObject[];
    },
    async download(path) {
      const { data, error } = await supabaseAdmin.storage.from('corpus-archives').download(path);
      if (error || !data) throw new Error(error?.message || 'Object not found');
      const bytes = new Uint8Array(await data.arrayBuffer());
      if (bytes.byteLength > MAX_RECOVERY_BYTES) throw new Error('Object exceeds the 5 MB upload limit');
      return bytes;
    },
    sha256Hex: (bytes) => sha256Hex(bytes),
    async findActiveBySha(sha) {
      const { data } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id, corpus_seq')
        .eq('sha256', sha)
        .eq('is_trashed', false)
        .neq('status', 'failed')
        .limit(1)
        .maybeSingle();
      return data ? { upload_id: String(data.id), corpus_seq: data.corpus_seq ?? null } : null;
    },
    identify: (bytes) => readArchiveIdentity(bytes, MAX_RECOVERY_BYTES),
    async findActiveByIdentity(identity) {
      const lookups: { column: string; value: string; match: 'batch_id' | 'content' }[] = [];
      if (identity.batch_id) lookups.push({ column: 'v21_batch_id', value: identity.batch_id, match: 'batch_id' });
      if (identity.content_sha256) lookups.push({ column: 'content_sha256', value: identity.content_sha256, match: 'content' });
      for (const l of lookups) {
        const { data } = await supabaseAdmin
          .from('corpus_uploads')
          .select('id, corpus_seq')
          .eq(l.column, l.value)
          .eq('is_trashed', false)
          .neq('status', 'failed')
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (data) return { upload_id: String(data.id), corpus_seq: data.corpus_seq ?? null, match: l.match };
      }
      return null;
    },
    async findOriginalFilename(sha) {
      const { data } = await supabaseAdmin
        .from('upload_diagnostics')
        .select('sample_items')
        // supabase-js turns a JS array into a Postgres array literal; jsonb needs JSON.
        .filter('sample_items', 'cs', JSON.stringify([{ file_sha256: sha }]))
        .order('last_seen_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      const items = Array.isArray(data?.sample_items) ? data.sample_items : [];
      const hit = items.find((x: Record<string, unknown>) => x?.file_sha256 === sha);
      const name = typeof hit?.file_name === 'string' ? hit.file_name.trim().slice(0, 180) : '';
      return name.toLowerCase().endsWith('.zip') ? name : null;
    },
    async screen(bytes) {
      if (!(await isR12ArchiveBytes(bytes, MAX_RECOVERY_BYTES))) {
        throw new Error('Not an r12.1 archive (legacy format); recover it by hand');
      }
      const screened = await screenR12Archive(bytes, MAX_RECOVERY_BYTES);
      return {
        format_version: R12_FORMAT_VERSION,
        batch_id: screened.batch_id,
        content_sha256: screened.content_sha256 ?? (await computeZipContentSha256(bytes, MAX_RECOVERY_BYTES)),
        case_raw_hashes: screened.case_raw_hashes,
        summary: screened.summary,
      };
    },
    async submit(item) {
      const { data, error } = await supabaseAdmin.rpc('submit_corpus_uploads_batch', { p_items: [item] });
      if (error) throw new Error(error.message || 'submit_corpus_uploads_batch failed');
      const row = Array.isArray(data) ? data[0] : null;
      if (!row) throw new Error('submit_corpus_uploads_batch returned no row');
      return {
        status: String(row.status),
        reason: row.reason ?? null,
        upload_id: row.upload_id ?? null,
        corpus_seq: typeof row.corpus_seq === 'number' ? row.corpus_seq : null,
      };
    },
    async removeUnreferenced(path) {
      const { data: ref } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id')
        .eq('storage_path', path)
        .limit(1)
        .maybeSingle();
      if (ref) return false;
      const { data, error } = await supabaseAdmin.storage.from('corpus-archives').remove([path]);
      return !error && Array.isArray(data) && data.length > 0;
    },
    finalize,
    async record(o) {
      const { error } = await supabaseAdmin.rpc('record_staged_upload_recovery', {
        p_storage_path: o.storage_path,
        p_owner_id: o.owner_id,
        p_size: o.size,
        p_sha256: o.sha256,
        p_status: o.status,
        p_detail: o.detail,
        p_upload_id: o.upload_id,
        p_corpus_seq: o.corpus_seq,
        p_object_created_at: o.object_created_at,
      });
      if (error) throw new Error(error.message || 'Recording recovery failed');
    },
    randomUuid: () => crypto.randomUUID(),
    now: () => Date.now(),
  };
}

/**
 * POST ?action=recover_staged_uploads
 * Callers: pg_cron with x-recovery-secret, or an admin (dry_run defaults to true for admins).
 */
export async function handleRecoverStagedUploads(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  finalize: StagedRecoveryAdapter['finalize'],
  body: Record<string, unknown>,
  fromCron: boolean
): Promise<StagedRecoverySummary> {
  const options = clampRecoveryOptions({
    ...body,
    dry_run: fromCron ? false : body.dry_run ?? true,
    recheck: fromCron ? false : body.recheck,
  });
  return recoverStagedUploads(createStagedRecoveryAdapter(supabaseAdmin, finalize), options);
}

/**
 * POST ?action=discard_staged_uploads (admin). Permanently removes staged objects an
 * admin has decided not to recover: only those recorded as needs_attention, only
 * while no corpus_uploads row points at them. Deletes the object and its recovery
 * record. Dry run unless {"dry_run": false}.
 */
export async function handleDiscardStagedUploads(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  body: Record<string, unknown>
): Promise<{ ok: true; dry_run: boolean; matched: number; discarded: number; skipped: { storage_path: string; reason: string }[] }> {
  const dryRun = body.dry_run !== false;
  const only = Array.isArray(body.storage_paths) ? new Set(body.storage_paths.map(String)) : null;
  const { data, error } = await supabaseAdmin
    .from('staged_upload_recoveries')
    .select('storage_path')
    .eq('status', 'needs_attention')
    .limit(500);
  if (error) throw new Error(error.message || 'Listing needs_attention uploads failed');
  const rows = ((data ?? []) as { storage_path: string }[]).filter((r) => !only || only.has(r.storage_path));
  const skipped: { storage_path: string; reason: string }[] = [];
  let discarded = 0;
  for (const { storage_path } of rows) {
    const { data: ref } = await supabaseAdmin.from('corpus_uploads').select('id').eq('storage_path', storage_path).limit(1).maybeSingle();
    if (ref) {
      skipped.push({ storage_path, reason: 'an upload row references it' });
      continue;
    }
    if (dryRun) continue;
    const { error: rmErr } = await supabaseAdmin.storage.from('corpus-archives').remove([storage_path]);
    if (rmErr) {
      skipped.push({ storage_path, reason: rmErr.message || 'storage delete failed' });
      continue;
    }
    const { error: delErr } = await supabaseAdmin.from('staged_upload_recoveries').delete().eq('storage_path', storage_path).eq('status', 'needs_attention');
    if (delErr) {
      skipped.push({ storage_path, reason: delErr.message || 'record delete failed' });
      continue;
    }
    discarded += 1;
  }
  return { ok: true, dry_run: dryRun, matched: rows.length, discarded, skipped };
}
