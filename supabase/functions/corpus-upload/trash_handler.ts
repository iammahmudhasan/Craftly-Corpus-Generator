import {
  type DeleteItemError,
  type DeleteTargetRow,
  normalizeDeleteUploadIds,
} from './delete_handler.ts';

export interface TrashHandlerAdapter {
  fetchTargetUploads(uploadIds: string[]): Promise<DeleteTargetRow[]>;
  updateTrashState(
    uploadIds: string[],
    actorId: string,
    isTrashed: boolean
  ): Promise<{
    updatedIds: string[];
    updatedCount: number;
    indexBatchesUpdatedCount: number;
  }>;
}

export interface TrashBatchResult {
  ok: boolean;
  isTrashed: boolean;
  updatedIds: string[];
  failedIds: string[];
  updatedCount: number;
  indexBatchesUpdatedCount: number;
  errors: DeleteItemError[];
}

/**
 * Atomically moves authorized uploads to Trash (is_trashed = true) or restores them
 * back to active corpus management (is_trashed = false) while preserving files in Storage.
 */
export async function runBatchTrashUploads(
  adapter: TrashHandlerAdapter,
  params: {
    uploadIds: unknown;
    callerUserId: string;
    isAdmin: boolean;
    isTrashed: boolean;
  }
): Promise<{ httpStatus: number; body: TrashBatchResult | { error: string } }> {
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

  const authorizedIds: string[] = [];
  const failedIds: string[] = [];
  const errors: DeleteItemError[] = [];

  for (const id of targetIds) {
    const row = rowById.get(id);
    if (!row) {
      failedIds.push(id);
      errors.push({ id, reason: 'Upload record not found.' });
      continue;
    }
    if (!params.isAdmin && row.uploaded_by !== params.callerUserId) {
      failedIds.push(id);
      errors.push({
        id,
        reason: params.isTrashed
          ? 'Forbidden: you can only move your own uploads to Trash.'
          : 'Forbidden: you can only restore your own uploads.',
      });
      continue;
    }
    authorizedIds.push(row.id);
  }

  if (authorizedIds.length === 0 && failedIds.length > 0) {
    const allNotFound = errors.every((e) => e.reason === 'Upload record not found.');
    return {
      httpStatus: allNotFound ? 404 : 403,
      body: {
        ok: false,
        isTrashed: params.isTrashed,
        updatedIds: [],
        failedIds,
        updatedCount: 0,
        indexBatchesUpdatedCount: 0,
        errors,
      },
    };
  }

  const rpcRes = await adapter.updateTrashState(
    authorizedIds,
    params.callerUserId,
    params.isTrashed
  );

  const updatedSet = new Set(rpcRes.updatedIds.map((id) => id.toLowerCase()));
  for (const id of authorizedIds) {
    if (!updatedSet.has(id.toLowerCase()) && !failedIds.includes(id)) {
      failedIds.push(id);
      errors.push({ id, reason: 'Database update did not modify row.' });
    }
  }

  return {
    httpStatus: 200,
    body: {
      ok: failedIds.length === 0,
      isTrashed: params.isTrashed,
      updatedIds: rpcRes.updatedIds,
      failedIds,
      updatedCount: rpcRes.updatedCount,
      indexBatchesUpdatedCount: rpcRes.indexBatchesUpdatedCount,
      errors,
    },
  };
}
