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
  if (!params.isAdmin) {
    return {
      httpStatus: 403,
      body: {
        error: params.isTrashed
          ? 'Forbidden: admin access is required to move corpus archives to Trash.'
          : 'Forbidden: admin access is required to restore corpus archives from Trash.',
      },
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

export type TrainingStatusValue = 'none' | 'in_training' | 'completed';

export const VALID_TRAINING_STATUSES = new Set<TrainingStatusValue>([
  'none',
  'in_training',
  'completed',
]);

export interface TrainingStatusTargetRow extends DeleteTargetRow {
  status?: string | null;
  is_trashed?: boolean | null;
  training_status?: string | null;
}

export interface TrainingStatusBatchResult {
  ok: boolean;
  trainingStatus: TrainingStatusValue;
  updatedIds: string[];
  failedIds: string[];
  updatedCount: number;
  errors: DeleteItemError[];
}

export interface TrainingStatusHandlerAdapter {
  fetchTargetUploads(uploadIds: string[]): Promise<TrainingStatusTargetRow[]>;
  updateTrainingStatus(
    uploadIds: string[],
    actorId: string,
    trainingStatus: TrainingStatusValue
  ): Promise<{ updatedIds: string[]; updatedCount: number }>;
}

/**
 * Transitions non-trashed, non-failed uploads between Active ('none'), Training ('in_training'),
 * and Completed ('completed'). Restricted to admins.
 */
export async function runBatchTrainingStatusUpdate(
  adapter: TrainingStatusHandlerAdapter,
  params: {
    uploadIds: unknown;
    callerUserId: string;
    isAdmin: boolean;
    trainingStatus: unknown;
  }
): Promise<{ httpStatus: number; body: TrainingStatusBatchResult | { error: string } }> {
  if (!params.isAdmin) {
    return {
      httpStatus: 403,
      body: { error: 'Forbidden: admin access is required to manage the Training queue.' },
    };
  }

  const rawStatus =
    typeof params.trainingStatus === 'string' ? params.trainingStatus.trim().toLowerCase() : '';
  if (!VALID_TRAINING_STATUSES.has(rawStatus as TrainingStatusValue)) {
    return {
      httpStatus: 400,
      body: {
        error: 'Invalid trainingStatus. Expected one of: none, in_training, completed.',
      },
    };
  }
  const trainingStatus = rawStatus as TrainingStatusValue;

  const parsed = normalizeDeleteUploadIds(params.uploadIds);
  if (parsed.error) {
    return { httpStatus: 400, body: { error: parsed.error } };
  }

  const targetIds = parsed.ids;
  const rows = await adapter.fetchTargetUploads(targetIds);
  const rowById = new Map<string, TrainingStatusTargetRow>();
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
    if (row.is_trashed) {
      failedIds.push(id);
      errors.push({
        id,
        reason: 'Trashed archives cannot enter or update the Training queue. Restore them first.',
      });
      continue;
    }
    if (row.status === 'failed') {
      failedIds.push(id);
      errors.push({
        id,
        reason: 'Failed uploads cannot be sent to Training.',
      });
      continue;
    }
    authorizedIds.push(row.id);
  }

  if (authorizedIds.length === 0 && failedIds.length > 0) {
    const allNotFound = errors.every((e) => e.reason === 'Upload record not found.');
    return {
      httpStatus: allNotFound ? 404 : 409,
      body: {
        ok: false,
        trainingStatus,
        updatedIds: [],
        failedIds,
        updatedCount: 0,
        errors,
      },
    };
  }

  const rpcRes = await adapter.updateTrainingStatus(
    authorizedIds,
    params.callerUserId,
    trainingStatus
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
      trainingStatus,
      updatedIds: rpcRes.updatedIds,
      failedIds,
      updatedCount: rpcRes.updatedCount,
      errors,
    },
  };
}

export type QualityStatusValue =
  | 'unchecked'
  | 'in_quality_check'
  | 'needs_fix'
  | 'quality_passed';

export const VALID_QUALITY_STATUSES = new Set<QualityStatusValue>([
  'unchecked',
  'in_quality_check',
  'needs_fix',
  'quality_passed',
]);

export interface QualityStatusTargetRow extends DeleteTargetRow {
  status?: string | null;
  is_trashed?: boolean | null;
  in_quality_queue?: boolean | null;
  quality_status?: string | null;
  training_status?: string | null;
}

export interface QualityStatusBatchResult {
  ok: boolean;
  inQualityQueue: boolean | null;
  qualityStatus: QualityStatusValue | null;
  updatedIds: string[];
  failedIds: string[];
  updatedCount: number;
  errors: DeleteItemError[];
}

export interface QualityStatusHandlerAdapter {
  fetchTargetUploads(uploadIds: string[]): Promise<QualityStatusTargetRow[]>;
  updateQualityStatus(params: {
    uploadIds: string[];
    actorId: string;
    inQualityQueue: boolean | null;
    qualityStatus: QualityStatusValue | null;
    qualityNotes: string | null;
    updateNotes: boolean;
  }): Promise<{ updatedIds: string[]; updatedCount: number }>;
}

/**
 * Transitions non-trashed, non-failed uploads into/out of Quality Check and updates quality audit status.
 * Restricted exclusively to admins.
 */
export async function runBatchQualityStatusUpdate(
  adapter: QualityStatusHandlerAdapter,
  params: {
    uploadIds: unknown;
    callerUserId: string;
    isAdmin: boolean;
    inQualityQueue?: unknown;
    qualityStatus?: unknown;
    qualityNotes?: unknown;
    updateNotes?: boolean;
  }
): Promise<{ httpStatus: number; body: QualityStatusBatchResult | { error: string } }> {
  if (!params.isAdmin) {
    return {
      httpStatus: 403,
      body: { error: 'Forbidden: admin access is required to manage Quality Check.' },
    };
  }

  let inQualityQueue: boolean | null = null;
  if (typeof params.inQualityQueue === 'boolean') {
    inQualityQueue = params.inQualityQueue;
  }

  let qualityStatus: QualityStatusValue | null = null;
  if (params.qualityStatus !== undefined && params.qualityStatus !== null && params.qualityStatus !== '') {
    const raw = String(params.qualityStatus).trim().toLowerCase();
    if (!VALID_QUALITY_STATUSES.has(raw as QualityStatusValue)) {
      return {
        httpStatus: 400,
        body: {
          error:
            'Invalid qualityStatus. Expected one of: unchecked, in_quality_check, needs_fix, quality_passed.',
        },
      };
    }
    qualityStatus = raw as QualityStatusValue;
  }

  if (inQualityQueue === null && qualityStatus === null && !params.updateNotes) {
    return {
      httpStatus: 400,
      body: { error: 'Provide inQualityQueue, qualityStatus, or qualityNotes to update.' },
    };
  }

  const parsed = normalizeDeleteUploadIds(params.uploadIds);
  if (parsed.error) {
    return { httpStatus: 400, body: { error: parsed.error } };
  }

  const targetIds = parsed.ids;
  const rows = await adapter.fetchTargetUploads(targetIds);
  const rowById = new Map<string, QualityStatusTargetRow>();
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
    if (row.is_trashed) {
      failedIds.push(id);
      errors.push({
        id,
        reason: 'Trashed archives cannot enter or update Quality Check. Restore them first.',
      });
      continue;
    }
    if (row.status === 'failed') {
      failedIds.push(id);
      errors.push({
        id,
        reason: 'Failed uploads cannot enter Quality Check.',
      });
      continue;
    }
    authorizedIds.push(row.id);
  }

  if (authorizedIds.length === 0 && failedIds.length > 0) {
    const allNotFound = errors.every((e) => e.reason === 'Upload record not found.');
    return {
      httpStatus: allNotFound ? 404 : 409,
      body: {
        ok: false,
        inQualityQueue,
        qualityStatus,
        updatedIds: [],
        failedIds,
        updatedCount: 0,
        errors,
      },
    };
  }

  const updateNotes = Boolean(params.updateNotes);
  const qualityNotes =
    typeof params.qualityNotes === 'string' && params.qualityNotes.trim()
      ? params.qualityNotes.trim().slice(0, 1000)
      : null;

  const rpcRes = await adapter.updateQualityStatus({
    uploadIds: authorizedIds,
    actorId: params.callerUserId,
    inQualityQueue,
    qualityStatus,
    qualityNotes,
    updateNotes,
  });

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
      inQualityQueue,
      qualityStatus,
      updatedIds: rpcRes.updatedIds,
      failedIds,
      updatedCount: rpcRes.updatedCount,
      errors,
    },
  };
}
