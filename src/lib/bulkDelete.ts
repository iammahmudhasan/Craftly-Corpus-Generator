import type { CorpusUpload } from '../types/database';

export const DELETE_BATCH_SIZE = 25;

export interface ContributorSummary {
  id: string;
  email: string | null;
  full_name: string | null;
  role: string;
  upload_count: number;
  total_size_bytes: number;
}

export interface UploadFilterCriteria {
  searchQuery: string;
  contributorIdFilter: string;
  statusFilter: string;
  datasetFilter: string;
}

export interface DeleteBatchApiResponse {
  ok: boolean;
  deletedIds: string[];
  failedIds: string[];
  storageDeletedCount: number;
  dbDeletedCount: number;
  indexBatchesDeletedCount?: number;
  errors: { id: string; reason: string }[];
}

export interface ChunkedDeleteProgress {
  processed: number;
  total: number;
  deletedCount: number;
  failedCount: number;
  storageDeletedCount: number;
  dbDeletedCount: number;
}

export function chunkIds(ids: string[], chunkSize: number = DELETE_BATCH_SIZE): string[][] {
  const safeSize = Math.max(1, Math.floor(chunkSize));
  const unique = Array.from(new Set(ids.filter(Boolean)));
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += safeSize) {
    chunks.push(unique.slice(i, i + safeSize));
  }
  return chunks;
}

export function filterUploadsForTable(
  uploads: CorpusUpload[],
  criteria: UploadFilterCriteria
): CorpusUpload[] {
  const q = criteria.searchQuery.trim().toLowerCase();
  const normalizedQ = q.startsWith('#') ? q.slice(1) : q;

  return uploads.filter((u) => {
    if (criteria.contributorIdFilter !== 'all' && u.uploaded_by !== criteria.contributorIdFilter) {
      return false;
    }
    if (criteria.statusFilter !== 'all' && u.status !== criteria.statusFilter) {
      return false;
    }
    if (criteria.datasetFilter !== 'all' && u.dataset_name !== criteria.datasetFilter) {
      return false;
    }
    if (!q) return true;

    const seqMatch =
      typeof u.corpus_seq === 'number' &&
      (String(u.corpus_seq) === normalizedQ || `#${u.corpus_seq}` === q);

    return (
      seqMatch ||
      u.original_filename.toLowerCase().includes(q) ||
      u.batch_id.toLowerCase().includes(q) ||
      u.uploaded_by.toLowerCase().includes(q) ||
      u.dataset_name.toLowerCase().includes(q) ||
      Boolean(u.sha256 && u.sha256.toLowerCase().includes(q)) ||
      Boolean(u.uploader_profile?.email && u.uploader_profile.email.toLowerCase().includes(q)) ||
      Boolean(u.uploader_profile?.full_name && u.uploader_profile.full_name.toLowerCase().includes(q))
    );
  });
}

export function areAllVisibleSelected(selectedIds: Set<string>, visibleIds: string[]): boolean {
  if (visibleIds.length === 0) return false;
  return visibleIds.every((id) => selectedIds.has(id));
}

export function countVisibleSelected(selectedIds: Set<string>, visibleIds: string[]): number {
  let count = 0;
  for (const id of visibleIds) {
    if (selectedIds.has(id)) count += 1;
  }
  return count;
}

export function toggleSingleSelection(selectedIds: Set<string>, id: string): Set<string> {
  const next = new Set(selectedIds);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  return next;
}

export function toggleSelectAllVisible(
  selectedIds: Set<string>,
  visibleIds: string[]
): Set<string> {
  const next = new Set(selectedIds);
  if (areAllVisibleSelected(selectedIds, visibleIds)) {
    for (const id of visibleIds) {
      next.delete(id);
    }
  } else {
    for (const id of visibleIds) {
      next.add(id);
    }
  }
  return next;
}

export async function runChunkedDelete(
  uploadIds: string[],
  deleteBatchFn: (chunk: string[]) => Promise<DeleteBatchApiResponse>,
  options: {
    chunkSize?: number;
    onChunkComplete?: (chunkDeletedIds: string[], progress: ChunkedDeleteProgress) => void;
  } = {}
): Promise<DeleteBatchApiResponse> {
  const chunks = chunkIds(uploadIds, options.chunkSize ?? DELETE_BATCH_SIZE);
  const total = chunks.reduce((sum, c) => sum + c.length, 0);

  const deletedIds: string[] = [];
  const failedIds: string[] = [];
  const errors: { id: string; reason: string }[] = [];
  let storageDeletedCount = 0;
  let dbDeletedCount = 0;
  let indexBatchesDeletedCount = 0;
  let processed = 0;

  for (const chunk of chunks) {
    try {
      const res = await deleteBatchFn(chunk);
      deletedIds.push(...(res.deletedIds || []));
      failedIds.push(...(res.failedIds || []));
      errors.push(...(res.errors || []));
      storageDeletedCount += Number(res.storageDeletedCount || 0);
      dbDeletedCount += Number(res.dbDeletedCount || 0);
      indexBatchesDeletedCount += Number(res.indexBatchesDeletedCount || 0);
      processed += chunk.length;

      options.onChunkComplete?.(res.deletedIds || [], {
        processed,
        total,
        deletedCount: deletedIds.length,
        failedCount: failedIds.length,
        storageDeletedCount,
        dbDeletedCount,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Batch delete request failed';
      for (const id of chunk) {
        failedIds.push(id);
        errors.push({ id, reason: msg });
      }
      processed += chunk.length;
      options.onChunkComplete?.([], {
        processed,
        total,
        deletedCount: deletedIds.length,
        failedCount: failedIds.length,
        storageDeletedCount,
        dbDeletedCount,
      });
    }
  }

  return {
    ok: failedIds.length === 0,
    deletedIds,
    failedIds,
    storageDeletedCount,
    dbDeletedCount,
    indexBatchesDeletedCount,
    errors,
  };
}
