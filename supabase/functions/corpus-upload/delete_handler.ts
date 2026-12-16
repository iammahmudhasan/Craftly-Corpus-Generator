export const MAX_DELETE_IDS_PER_REQUEST = 100;
export const STORAGE_DELETE_CHUNK_SIZE = 25;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DeleteTargetRow {
  id: string;
  uploaded_by: string | null;
  storage_path: string | null;
  original_filename?: string | null;
}

export interface DeleteItemError {
  id: string;
  reason: string;
}

export interface DeleteBatchResult {
  ok: boolean;
  deletedIds: string[];
  failedIds: string[];
  storageDeletedCount: number;
  dbDeletedCount: number;
  indexBatchesDeletedCount: number;
  errors: DeleteItemError[];
}

export interface DeleteHandlerAdapter {
  fetchTargetUploads(uploadIds: string[]): Promise<DeleteTargetRow[]>;
  removeStorageObjects(paths: string[]): Promise<{ removedCount: number; error: string | null }>;
  /**
   * Paths (of those given) that a row outside excludeIds still references. null when the
   * check could not run, in which case no storage object is removed.
   */
  findPathsHeldByOtherRows?(paths: string[], excludeIds: string[]): Promise<Set<string> | null>;
  deleteDbUploads(
    uploadIds: string[],
    actorId: string
  ): Promise<{ deletedIds: string[]; dbDeletedCount: number; indexBatchesDeletedCount: number }>;
}

export function isNotFoundStorageError(message: string | null | undefined): boolean {
  if (!message) return false;
  return /not\s*found|no\s*such|does\s*not\s*exist|\b404\b/i.test(message);
}

export function normalizeDeleteUploadIds(rawIds: unknown): { ids: string[]; error?: string } {
  if (!Array.isArray(rawIds)) {
    return { ids: [], error: 'Request body must include uploadIds as an array of UUID strings.' };
  }
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const raw of rawIds) {
    if (typeof raw !== 'string') {
      return { ids: [], error: 'All uploadIds entries must be valid UUID strings.' };
    }
    const trimmed = raw.trim().toLowerCase();
    if (!UUID_REGEX.test(trimmed)) {
      return { ids: [], error: `Invalid upload UUID: ${raw}` };
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      ids.push(trimmed);
    }
  }
  if (ids.length === 0) {
    return { ids: [], error: 'uploadIds must contain at least one upload ID.' };
  }
  if (ids.length > MAX_DELETE_IDS_PER_REQUEST) {
    return {
      ids: [],
      error: `Too many uploadIds in one request (max ${MAX_DELETE_IDS_PER_REQUEST}). Chunk deletions on the client.`,
    };
  }
  return { ids };
}

/**
 * Deletes target uploads safely: checks caller permissions, removes objects from
 * Storage (`corpus-archives`) in bounded chunks ignoring 404/missing objects, then
 * atomically deletes verified rows and linked index batches in Postgres.
 */
export async function runBatchDeleteUploads(
  adapter: DeleteHandlerAdapter,
  params: { uploadIds: unknown; callerUserId: string; isAdmin: boolean }
): Promise<{ httpStatus: number; body: DeleteBatchResult | { error: string } }> {
  if (!params.isAdmin) {
    return {
      httpStatus: 403,
      body: { error: 'Forbidden: admin access is required to delete corpus archives.' },
    };
  }

  const parsed = normalizeDeleteUploadIds(params.uploadIds);
  if (parsed.error) {
    return { httpStatus: 400, body: { error: parsed.error } };
  }

  const targetIds = parsed.ids;
  const rows = await adapter.fetchTargetUploads(targetIds);
  const rowById = new Map<string, DeleteTargetRow>();
  for (const row of rows) {
    rowById.set(row.id.toLowerCase(), row);
  }

  const missingIds: string[] = [];
  const authorizedRows: DeleteTargetRow[] = [];
  const failedIds: string[] = [];
  const errors: DeleteItemError[] = [];

  for (const id of targetIds) {
    const row = rowById.get(id);
    if (!row) {
      // Idempotent retry behavior: already absent from corpus_uploads
      missingIds.push(id);
      continue;
    }
    authorizedRows.push(row);
  }

  if (authorizedRows.length === 0 && failedIds.length > 0 && missingIds.length === 0) {
    return {
      httpStatus: 403,
      body: {
        ok: false,
        deletedIds: [],
        failedIds,
        storageDeletedCount: 0,
        dbDeletedCount: 0,
        indexBatchesDeletedCount: 0,
        errors,
      },
    };
  }

  let storageDeletedCount = 0;
  const dbDeletableIds: string[] = [];

  // Process storage deletions in bounded sub-chunks
  const rowsWithPath: DeleteTargetRow[] = [];
  for (const row of authorizedRows) {
    const cleanPath = typeof row.storage_path === 'string' ? row.storage_path.trim() : '';
    const hasTraversal = /(^|\/)\.\.(\/|$)/.test(cleanPath);
    const ownedPathPrefix = `${params.callerUserId.toLowerCase()}/`;
    const isOwnerScopedPath = cleanPath.toLowerCase().startsWith(ownedPathPrefix);
    if (!cleanPath) {
      dbDeletableIds.push(row.id);
    } else if (hasTraversal || (!params.isAdmin && !isOwnerScopedPath)) {
      failedIds.push(row.id);
      errors.push({
        id: row.id,
        reason: 'Forbidden: storage path violates caller ownership or path safety rules.',
      });
    } else {
      rowsWithPath.push({ ...row, storage_path: cleanPath });
    }
  }

  // Never remove an object another (surviving) row still points to: the DB row is deleted,
  // the shared file stays with its other owner.
  if (rowsWithPath.length > 0 && adapter.findPathsHeldByOtherRows) {
    const sharedPaths = await adapter
      .findPathsHeldByOtherRows(
        Array.from(new Set(rowsWithPath.map((r) => r.storage_path!))),
        authorizedRows.map((r) => r.id)
      )
      .catch(() => null);
    if (sharedPaths === null) {
      for (const row of rowsWithPath) {
        failedIds.push(row.id);
        errors.push({ id: row.id, reason: 'Could not verify storage path ownership; nothing deleted.' });
      }
      rowsWithPath.length = 0;
    } else if (sharedPaths.size > 0) {
      for (let idx = rowsWithPath.length - 1; idx >= 0; idx--) {
        if (sharedPaths.has(rowsWithPath[idx].storage_path!)) {
          dbDeletableIds.push(rowsWithPath[idx].id);
          rowsWithPath.splice(idx, 1);
        }
      }
    }
  }

  for (let i = 0; i < rowsWithPath.length; i += STORAGE_DELETE_CHUNK_SIZE) {
    const chunk = rowsWithPath.slice(i, i + STORAGE_DELETE_CHUNK_SIZE);
    const paths = Array.from(new Set(chunk.map((r) => r.storage_path!)));
    const batchRes = await adapter.removeStorageObjects(paths);

    if (!batchRes.error || isNotFoundStorageError(batchRes.error)) {
      storageDeletedCount += batchRes.error ? 0 : batchRes.removedCount;
      for (const row of chunk) {
        dbDeletableIds.push(row.id);
      }
      continue;
    }

    // Isolate failures per object so one storage error doesn't block healthy items
    for (const row of chunk) {
      const singleRes = await adapter.removeStorageObjects([row.storage_path!]);
      if (!singleRes.error || isNotFoundStorageError(singleRes.error)) {
        storageDeletedCount += singleRes.error ? 0 : singleRes.removedCount;
        dbDeletableIds.push(row.id);
      } else {
        failedIds.push(row.id);
        errors.push({
          id: row.id,
          reason: `Storage delete failed (${row.storage_path}): ${singleRes.error}`,
        });
      }
    }
  }

  let dbDeletedIds: string[] = [];
  let dbDeletedCount = 0;
  let indexBatchesDeletedCount = 0;

  if (dbDeletableIds.length > 0) {
    const dbRes = await adapter.deleteDbUploads(dbDeletableIds, params.callerUserId);
    dbDeletedIds = dbRes.deletedIds;
    dbDeletedCount = dbRes.dbDeletedCount;
    indexBatchesDeletedCount = dbRes.indexBatchesDeletedCount;
  }

  const deletedSet = new Set<string>([...dbDeletedIds.map((id) => id.toLowerCase()), ...missingIds]);
  for (const id of dbDeletableIds) {
    if (!deletedSet.has(id.toLowerCase()) && !failedIds.includes(id)) {
      failedIds.push(id);
      errors.push({ id, reason: 'Database deletion did not remove row.' });
    }
  }

  return {
    httpStatus: 200,
    body: {
      ok: failedIds.length === 0,
      deletedIds: Array.from(deletedSet),
      failedIds,
      storageDeletedCount,
      dbDeletedCount,
      indexBatchesDeletedCount,
      errors,
    },
  };
}
