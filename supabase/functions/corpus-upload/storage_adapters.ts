import { archiveStorage } from '../_shared/archive_storage.ts';
import { type DeleteHandlerAdapter, type DeleteTargetRow } from './delete_handler.ts';
import { realignNonCanonicalStorageBatch, type SerialStorageAdapter, type SerialStorageTargetRow } from './serial_storage.ts';

export function createSupabaseSerialStorageAdapter(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): SerialStorageAdapter {
  return {
    async fetchUploadById(uploadId: string): Promise<SerialStorageTargetRow | null> {
      const { data, error } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id, batch_id, uploaded_by, corpus_seq, original_filename, storage_path, status, is_trashed, file_size_bytes')
        .eq('id', uploadId)
        .maybeSingle();
      if (error || !data) return null;
      return data as SerialStorageTargetRow;
    },
    async moveStorageObject(fromPath: string, toPath: string) {
      const { error } = await supabaseAdmin.storage.from('corpus-archives').move(fromPath, toPath);
      if (!error) return { ok: true };
      const msg = String(error.message || 'Storage move failed');
      const statusCode = String((error as { statusCode?: string | number }).statusCode ?? '');
      const alreadyExists =
        statusCode === '409' ||
        msg.toLowerCase().includes('already exists') ||
        msg.toLowerCase().includes('409');
      return { ok: false, alreadyExists, error: msg };
    },
    async storageObjectExists(path: string): Promise<boolean> {
      const slashIdx = path.lastIndexOf('/');
      const folder = slashIdx > 0 ? path.slice(0, slashIdx) : '';
      const filename = slashIdx >= 0 ? path.slice(slashIdx + 1) : path;
      const { data, error } = await supabaseAdmin.storage
        .from('corpus-archives')
        .list(folder, { limit: 1, search: filename });
      if (error || !Array.isArray(data)) return false;
      return data.some((item: { name?: string }) => item.name === filename);
    },
    async storageObjectSize(path: string): Promise<number | null> {
      const slashIdx = path.lastIndexOf('/');
      const folder = slashIdx > 0 ? path.slice(0, slashIdx) : '';
      const filename = slashIdx >= 0 ? path.slice(slashIdx + 1) : path;
      const { data, error } = await supabaseAdmin.storage
        .from('corpus-archives')
        .list(folder, { limit: 100, search: filename });
      if (error || !Array.isArray(data)) return null;
      const match = data.find((item: { name?: string }) => item.name === filename) as
        | { metadata?: { size?: number | string } | null }
        | undefined;
      const size = Number(match?.metadata?.size);
      return Number.isFinite(size) && size >= 0 ? size : null;
    },
    async updateStoragePathInDb(uploadId: string, newStoragePath: string, expectedOldPath: string) {
      const { data, error } = await supabaseAdmin.rpc('update_corpus_serial_storage_path', {
        p_upload_id: uploadId,
        p_new_storage_path: newStoragePath,
        p_expected_old_path: expectedOldPath,
      });
      if (error) {
        return { ok: false, error: error.message || 'update_corpus_serial_storage_path RPC failed' };
      }
      if (!data || data.ok !== true) {
        return { ok: false, error: String(data?.error || 'Failed to persist serial storage_path') };
      }
      return { ok: true };
    },
  };
}

/** Max rows aligned inline after a trash/delete (sequential moves, ~0.3s each). */
export const POST_MUTATION_ALIGNMENT_LIMIT = 40;

export async function runBoundedStorageAlignment(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  options: { limit?: number; dryRun?: boolean; includeTrashed?: boolean } = {}
) {
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 150), 1), 500);
  const dryRun = Boolean(options.dryRun);
  const includeTrashed = Boolean(options.includeTrashed);

  const { data: lookupData, error: lookupErr } = await supabaseAdmin.rpc(
    'list_non_canonical_storage_uploads',
    {
      p_limit: limit,
      p_include_trashed: includeTrashed,
    }
  );
  if (lookupErr) {
    throw new Error(lookupErr.message || 'list_non_canonical_storage_uploads failed');
  }

  const parsed = (lookupData ?? {}) as {
    total_published?: number;
    total_non_canonical?: number;
    rows?: SerialStorageTargetRow[];
  };
  const totalPublished = Number(parsed.total_published || 0);
  const totalNonCanonicalBefore = Number(parsed.total_non_canonical || 0);
  const slice = Array.isArray(parsed.rows) ? parsed.rows : [];

  if (slice.length === 0) {
    return {
      ok: true,
      dry_run: dryRun,
      total_published: totalPublished,
      total_non_canonical_before: totalNonCanonicalBefore,
      processed: 0,
      renamed: 0,
      skipped: 0,
      parked: 0,
      failed: 0,
      remaining_non_canonical: 0,
      done: true,
      results: [],
    };
  }

  const adapter = createSupabaseSerialStorageAdapter(supabaseAdmin);
  const batchRes = await realignNonCanonicalStorageBatch(adapter, slice, { dryRun, concurrency: 1 });
  const completedInSlice = batchRes.renamed + batchRes.skipped;
  const remaining = dryRun
    ? totalNonCanonicalBefore
    : Math.max(totalNonCanonicalBefore - completedInSlice, 0);

  return {
    ok: batchRes.ok,
    dry_run: dryRun,
    total_published: totalPublished,
    total_non_canonical_before: totalNonCanonicalBefore,
    processed: batchRes.processed,
    renamed: batchRes.renamed,
    skipped: batchRes.skipped,
    parked: batchRes.parked,
    failed: batchRes.failed,
    remaining_non_canonical: remaining,
    done: remaining === 0,
    results: batchRes.results.slice(0, 25),
  };
}

export function createSupabaseDeleteAdapter(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): DeleteHandlerAdapter {
  return {
    async fetchTargetUploads(uploadIds: string[]): Promise<DeleteTargetRow[]> {
      const { data, error } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id, uploaded_by, storage_path, original_filename')
        .in('id', uploadIds);
      if (error) {
        throw new Error(error.message || 'Failed to query target uploads');
      }
      return (data ?? []) as DeleteTargetRow[];
    },
    async findPathsHeldByOtherRows(paths: string[], excludeIds: string[]) {
      const held = new Set<string>();
      const exclude = new Set(excludeIds.map((id) => id.toLowerCase()));
      for (let i = 0; i < paths.length; i += 100) {
        const { data, error } = await supabaseAdmin
          .from('corpus_uploads')
          .select('id, storage_path')
          .in('storage_path', paths.slice(i, i + 100));
        if (error) return null;
        for (const row of (data ?? []) as { id: string; storage_path: string | null }[]) {
          if (row.storage_path && !exclude.has(String(row.id).toLowerCase())) held.add(row.storage_path);
        }
      }
      return held;
    },
    async removeStorageObjects(paths: string[]) {
      if (paths.length === 0) return { removedCount: 0, error: null };
      const { data, error } = await archiveStorage(supabaseAdmin).remove(paths);
      if (error) {
        return { removedCount: 0, error: error.message || 'Storage remove failed' };
      }
      return {
        removedCount: Array.isArray(data) ? data.length : paths.length,
        error: null,
      };
    },
    async deleteDbUploads(uploadIds: string[], actorId: string) {
      const { data, error } = await supabaseAdmin.rpc('delete_corpus_uploads_batch', {
        p_upload_ids: uploadIds,
        p_actor_id: actorId,
      });
      if (error) {
        throw new Error(error.message || 'Database batch delete RPC failed');
      }
      const res = (data ?? {}) as {
        deleted_ids?: string[];
        db_deleted_count?: number;
        index_batches_deleted_count?: number;
      };
      return {
        deletedIds: Array.isArray(res.deleted_ids) ? res.deleted_ids : [],
        dbDeletedCount: Number(res.db_deleted_count || 0),
        indexBatchesDeletedCount: Number(res.index_batches_deleted_count || 0),
      };
    },
  };
}
