import { askServer } from '../../lib/askServer';
import type {
  DeleteBatchApiResponse,
  QualityStatusBatchApiResponse,
  TrainingStatusBatchApiResponse,
  TrashBatchApiResponse,
} from '../../lib/bulkDelete';
import { supabase, supabaseUrl } from '../../lib/supabase';
import type { QualityStatus, TrainingStatus } from '../../types/database';

export async function requireBulkActionAccessToken(): Promise<string> {
  if (!supabaseUrl) {
    throw new Error('Supabase URL is not configured.');
  }
  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (sessionErr || !accessToken) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  return accessToken;
}

export async function postBulkTrashChunk(params: {
  accessToken: string;
  isTrashed: boolean;
  chunk: string[];
}): Promise<
  TrashBatchApiResponse & {
    remainingNonCanonical: number;
  }
> {
  const actionName = params.isTrashed ? 'trash' : 'restore';
  const res = await askServer(`${supabaseUrl}/functions/v1/corpus-upload?action=${actionName}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ uploadIds: params.chunk }),
  });
  const payload = (await res.json().catch(() => ({}))) as Partial<TrashBatchApiResponse> & {
    error?: string;
    storageAlignment?: { remaining_non_canonical?: number; done?: boolean };
  };
  if (!res.ok) {
    throw new Error(payload.error || `Request failed with HTTP ${res.status}`);
  }
  return {
    ok: Boolean(payload.ok),
    isTrashed: params.isTrashed,
    updatedIds: Array.isArray(payload.updatedIds) ? payload.updatedIds : [],
    failedIds: Array.isArray(payload.failedIds) ? payload.failedIds : [],
    updatedCount: Number(payload.updatedCount || 0),
    indexBatchesUpdatedCount: Number(payload.indexBatchesUpdatedCount || 0),
    errors: Array.isArray(payload.errors) ? payload.errors : [],
    remainingNonCanonical: payload.storageAlignment
      ? Number(payload.storageAlignment.remaining_non_canonical || 0)
      : 0,
  };
}

export async function postBulkTrainingChunk(params: {
  accessToken: string;
  chunk: string[];
  trainingStatus: TrainingStatus;
}): Promise<TrainingStatusBatchApiResponse> {
  const res = await askServer(`${supabaseUrl}/functions/v1/corpus-upload?action=training_status`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      uploadIds: params.chunk,
      trainingStatus: params.trainingStatus,
    }),
  });
  const payload = (await res.json().catch(() => ({}))) as Partial<TrainingStatusBatchApiResponse> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(payload.error || `Request failed with HTTP ${res.status}`);
  }
  return {
    ok: Boolean(payload.ok),
    trainingStatus: params.trainingStatus,
    updatedIds: Array.isArray(payload.updatedIds) ? payload.updatedIds : [],
    failedIds: Array.isArray(payload.failedIds) ? payload.failedIds : [],
    updatedCount: Number(payload.updatedCount || 0),
    errors: Array.isArray(payload.errors) ? payload.errors : [],
  };
}

export async function postBulkQualityChunk(params: {
  accessToken: string;
  endpointAction: string;
  chunk: string[];
  inQualityQueue: boolean | null;
  qualityStatus: QualityStatus | null;
}): Promise<QualityStatusBatchApiResponse> {
  const res = await askServer(
    `${supabaseUrl}/functions/v1/corpus-upload?action=${params.endpointAction}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        uploadIds: params.chunk,
        ...(params.inQualityQueue !== null ? { inQualityQueue: params.inQualityQueue } : {}),
        ...(params.qualityStatus ? { qualityStatus: params.qualityStatus } : {}),
      }),
    }
  );
  const payload = (await res.json().catch(() => ({}))) as Partial<QualityStatusBatchApiResponse> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(payload.error || `Request failed with HTTP ${res.status}`);
  }
  return {
    ok: Boolean(payload.ok),
    inQualityQueue: params.inQualityQueue,
    qualityStatus: params.qualityStatus,
    updatedIds: Array.isArray(payload.updatedIds) ? payload.updatedIds : [],
    failedIds: Array.isArray(payload.failedIds) ? payload.failedIds : [],
    updatedCount: Number(payload.updatedCount || 0),
    errors: Array.isArray(payload.errors) ? payload.errors : [],
  };
}

export async function postBulkDeleteChunk(params: {
  accessToken: string;
  chunk: string[];
}): Promise<
  DeleteBatchApiResponse & {
    remainingNonCanonical: number;
  }
> {
  const res = await askServer(`${supabaseUrl}/functions/v1/corpus-upload?action=delete`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ uploadIds: params.chunk }),
  });
  const payload = (await res.json().catch(() => ({}))) as Partial<DeleteBatchApiResponse> & {
    error?: string;
    storageAlignment?: { remaining_non_canonical?: number; done?: boolean };
  };
  if (!res.ok) {
    throw new Error(payload.error || `Delete request failed with HTTP ${res.status}`);
  }
  return {
    ok: Boolean(payload.ok),
    deletedIds: Array.isArray(payload.deletedIds) ? payload.deletedIds : [],
    failedIds: Array.isArray(payload.failedIds) ? payload.failedIds : [],
    storageDeletedCount: Number(payload.storageDeletedCount || 0),
    dbDeletedCount: Number(payload.dbDeletedCount || 0),
    indexBatchesDeletedCount: Number(payload.indexBatchesDeletedCount || 0),
    errors: Array.isArray(payload.errors) ? payload.errors : [],
    remainingNonCanonical: payload.storageAlignment
      ? Number(payload.storageAlignment.remaining_non_canonical || 0)
      : 0,
  };
}

export function removeUpdatedIdsFromSet(prev: Set<string>, idSet: Set<string>): Set<string> {
  if (prev.size === 0) return prev;
  let next: Set<string> | null = null;
  for (const id of prev) {
    if (idSet.has(id.toLowerCase())) {
      if (!next) next = new Set(prev);
      next.delete(id);
    }
  }
  return next ?? prev;
}
