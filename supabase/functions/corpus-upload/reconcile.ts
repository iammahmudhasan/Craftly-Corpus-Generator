import { screenV21Archive, sha256Hex, type ScreenedArchive } from './static_worker.ts';

export const DEFAULT_RECONCILE_LIMIT = 5;
export const MAX_RECONCILE_LIMIT = 20;
export const DEFAULT_RECONCILE_BUDGET_MS = 10_000;
export const MAX_RECONCILE_BUDGET_MS = 25_000;
export const PER_ITEM_DOWNLOAD_TIMEOUT_MS = 8_000;

export interface ReconcileUploadRow {
  id: string;
  batch_id: string;
  uploaded_by: string;
  original_filename: string;
  storage_path: string;
  sha256: string | null;
  corpus_seq: number | null;
  dataset_name: string;
  model_version: string;
  file_size_bytes: number;
  status: string;
  created_at: string;
}

export interface ReconcileIndexedBatchRow {
  batch_id: string;
  source_sha256: string;
  candidate_sha256: string | null;
  published_corpus_seq: number | null;
  indexed_active: boolean;
}

export interface ReconcileStorageAudit {
  storageObjectsCount: number;
  failedCount: number;
  missingSeqCount: number;
  missingFromStorage: { batch_id: string; corpus_seq: number | null; storage_path: string }[];
  orphanedStorage: { storage_path: string; created_at?: string }[];
}

export interface ReconcileCursor {
  s: number | null;
  t?: string;
  i: string;
}

export interface ReconcileOptions {
  limit?: number;
  cursor?: string | null;
  offset?: number;
  budgetMs?: number;
  now?: () => number;
  screenFn?: (rawBytes: Uint8Array) => Promise<ScreenedArchive>;
}

export interface ReconcileItemError {
  batch_id: string;
  corpus_seq: number | null;
  reason: string;
}

export interface ReconcileSummary {
  ok: true;
  index_status: 'ready' | 'partial' | 'stale';
  last_reconciled_at: string;
  limit: number;
  processed_count: number;
  reconciled_count: number;
  skipped_count: number;
  removed_count: number;
  remaining_unindexed: number;
  unindexed_count: number;
  remaining_after_cursor: number;
  next_cursor: string | null;
  next_offset: number | null;
  has_more: boolean;
  timed_out_early: boolean;
  elapsed_ms: number;
  errors: ReconcileItemError[];
  missing_archives: { batch_id: string; corpus_seq: number | null; storage_path: string }[];
  unindexed_archives: string[];
  removed_archives: string[];
  audit_summary: Record<string, unknown>;
}

export function clampReconcileLimit(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_RECONCILE_LIMIT;
  return Math.min(Math.max(Math.floor(num), 1), MAX_RECONCILE_LIMIT);
}

export function clampReconcileBudgetMs(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_RECONCILE_BUDGET_MS;
  return Math.min(Math.max(Math.floor(num), 100), MAX_RECONCILE_BUDGET_MS);
}

export function encodeReconcileCursor(seq: number | null, createdAt: string, id: string): string {
  const payload = JSON.stringify({ s: seq, t: createdAt, i: id });
  const bytes = new TextEncoder().encode(payload);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeReconcileCursor(raw: string): ReconcileCursor | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const seq = Number(trimmed);
    return Number.isSafeInteger(seq) && seq >= 0 ? { s: seq, i: '' } : null;
  }
  try {
    const padded = trimmed.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((trimmed.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let idx = 0; idx < binary.length; idx++) {
      bytes[idx] = binary.charCodeAt(idx);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      s?: unknown;
      t?: unknown;
      i?: unknown;
    };
    const validSeq =
      parsed.s === null ||
      (typeof parsed.s === 'number' && Number.isSafeInteger(parsed.s) && parsed.s >= 0);
    if (!validSeq || typeof parsed.i !== 'string') {
      return null;
    }
    const validTime = parsed.t === undefined || typeof parsed.t === 'string';
    if (!validTime) return null;
    return {
      s: parsed.s as number | null,
      ...(typeof parsed.t === 'string' ? { t: parsed.t } : {}),
      i: parsed.i,
    };
  } catch {
    return null;
  }
}

function compareUploadOrder(a: ReconcileUploadRow, b: ReconcileUploadRow): number {
  const seqA = typeof a.corpus_seq === 'number' ? a.corpus_seq : Number.MAX_SAFE_INTEGER;
  const seqB = typeof b.corpus_seq === 'number' ? b.corpus_seq : Number.MAX_SAFE_INTEGER;
  if (seqA !== seqB) return seqA - seqB;
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function isAfterCursor(row: ReconcileUploadRow, cursor: ReconcileCursor): boolean {
  const rowSeq = typeof row.corpus_seq === 'number' ? row.corpus_seq : Number.MAX_SAFE_INTEGER;
  const curSeq = typeof cursor.s === 'number' ? cursor.s : Number.MAX_SAFE_INTEGER;
  if (rowSeq !== curSeq) return rowSeq > curSeq;
  if (cursor.t !== undefined && row.created_at !== cursor.t) {
    return row.created_at > cursor.t;
  }
  return row.id > cursor.i;
}

async function withDownloadTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Storage download timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export interface ReconcileStoreAdapter {
  downloadArchive: (storagePath: string) => Promise<{ bytes: Uint8Array | null; error?: string }>;
  commitBaseline: (payload: Record<string, unknown>) => Promise<{ ok: boolean; idempotent?: boolean; reason?: string }>;
  deleteRemovedBatch: (batchId: string, actorUserId: string) => Promise<void>;
  saveReconciliationState: (patch: Record<string, unknown>) => Promise<void>;
}

export async function runBoundedReconcile(
  params: {
    allUploads: ReconcileUploadRow[];
    indexedBatches: ReconcileIndexedBatchRow[];
    storageAudit: ReconcileStorageAudit;
    actorUserId: string;
    adapter: ReconcileStoreAdapter;
  },
  options: ReconcileOptions = {}
): Promise<ReconcileSummary> {
  const now = options.now ?? Date.now;
  const startedAt = now();
  const limit = clampReconcileLimit(options.limit);
  const budgetMs = clampReconcileBudgetMs(options.budgetMs);
  const screenFn = options.screenFn ?? ((rawBytes) => screenV21Archive(rawBytes, 32 << 20, { buildRepairedZip: false }));
  const decodedCursor = options.cursor ? decodeReconcileCursor(options.cursor) : null;
  const offset =
    !decodedCursor && typeof options.offset === 'number' && Number.isInteger(options.offset) && options.offset >= 0
      ? options.offset
      : 0;

  const publishedUploads = params.allUploads.filter((u) => u.status !== 'failed');
  const indexedBySeq = new Set(
    params.indexedBatches
      .map((b) => b.published_corpus_seq)
      .filter((s): s is number => typeof s === 'number')
  );
  const indexedBatchIds = new Set(params.indexedBatches.map((b) => b.batch_id));
  const indexedShas = new Set(
    params.indexedBatches.flatMap((b) => [b.source_sha256, b.candidate_sha256].filter((x): x is string => Boolean(x)))
  );
  const publishedSeqs = new Set(
    publishedUploads.map((u) => u.corpus_seq).filter((s): s is number => typeof s === 'number')
  );
  const publishedBatchIds = new Set(publishedUploads.map((u) => u.batch_id));
  const missingStorageBatchIds = new Set(params.storageAudit.missingFromStorage.map((m) => m.batch_id));

  const unindexedAll = publishedUploads
    .filter(
      (u) =>
        !indexedBatchIds.has(u.batch_id) &&
        (u.corpus_seq === null || !indexedBySeq.has(u.corpus_seq)) &&
        (!u.sha256 || !indexedShas.has(u.sha256))
    )
    .sort(compareUploadOrder);

  const removed = params.indexedBatches.filter(
    (b) =>
      (b.published_corpus_seq !== null && !publishedSeqs.has(b.published_corpus_seq)) ||
      (b.published_corpus_seq === null && !publishedBatchIds.has(b.batch_id))
  );

  const remainingPool = decodedCursor
    ? unindexedAll.filter((u) => isAfterCursor(u, decodedCursor))
    : unindexedAll.slice(offset);
  const batch = remainingPool.slice(0, limit);

  console.log(
    `[reconcile] start total_unindexed=${unindexedAll.length} pool=${remainingPool.length} batch=${batch.length} limit=${limit} budget_ms=${budgetMs}`
  );

  let timedOutEarly = false;
  let removedCount = 0;
  for (const rem of removed) {
    if (now() - startedAt >= budgetMs) {
      timedOutEarly = true;
      break;
    }
    await params.adapter.deleteRemovedBatch(rem.batch_id, params.actorUserId);
    removedCount += 1;
  }

  let processedCount = 0;
  let reconciledCount = 0;
  let skippedCount = 0;
  let lastProcessed: ReconcileUploadRow | null = null;
  const reconciledIds = new Set<string>();
  const errors: ReconcileItemError[] = [];

  for (const up of batch) {
    if (processedCount > 0 && now() - startedAt >= budgetMs) {
      timedOutEarly = true;
      break;
    }

    processedCount += 1;
    lastProcessed = up;

    if (missingStorageBatchIds.has(up.batch_id)) {
      skippedCount += 1;
      errors.push({
        batch_id: up.batch_id,
        corpus_seq: up.corpus_seq,
        reason: 'Missing storage object',
      });
      continue;
    }

    try {
      const { bytes: rawBytes, error: dlErr } = await withDownloadTimeout(
        params.adapter.downloadArchive(up.storage_path),
        PER_ITEM_DOWNLOAD_TIMEOUT_MS
      );
      if (dlErr || !rawBytes) {
        errors.push({
          batch_id: up.batch_id,
          corpus_seq: up.corpus_seq,
          reason: dlErr || 'Missing storage object',
        });
        continue;
      }

      const verifiedSha = await sha256Hex(rawBytes);
      if (up.sha256 && up.sha256 !== verifiedSha) {
        errors.push({
          batch_id: up.batch_id,
          corpus_seq: up.corpus_seq,
          reason: 'Storage digest mismatch',
        });
        continue;
      }

      const screened = await screenFn(rawBytes);
      const commitRes = await params.adapter.commitBaseline({
        batch_id: screened.batch_id,
        upload_batch_uuid: up.batch_id,
        published_corpus_seq: up.corpus_seq,
        source_sha256: screened.source_sha256,
        candidate_sha256: screened.candidate_sha256,
        projection_hash: screened.projection_hash,
        mode: 'baseline',
        uploaded_by: up.uploaded_by,
        original_filename: up.original_filename,
        dataset_name: up.dataset_name,
        model_version: up.model_version,
        storage_path: up.storage_path,
        original_storage_path: up.storage_path,
        candidate_storage_path: up.storage_path,
        file_size_bytes: rawBytes.length,
        case_count: screened.case_count,
        role_row_count: screened.role_row_count,
        events: screened.events,
        cases: screened.cases,
        role_pairs: screened.role_pairs,
      });

      if (!commitRes.ok) {
        errors.push({
          batch_id: up.batch_id,
          corpus_seq: up.corpus_seq,
          reason: commitRes.reason || 'Failed baseline commit',
        });
      } else {
        reconciledIds.add(up.id);
        if (commitRes.idempotent) {
          skippedCount += 1;
        } else {
          reconciledCount += 1;
        }
      }
    } catch (err) {
      errors.push({
        batch_id: up.batch_id,
        corpus_seq: up.corpus_seq,
        reason: err instanceof Error ? err.message : 'Failed baseline screening',
      });
    }

    if (processedCount < batch.length && now() - startedAt >= budgetMs) {
      timedOutEarly = true;
      break;
    }
  }

  const remainingUnindexedItems = unindexedAll.filter((u) => !reconciledIds.has(u.id));
  const remainingAfterCursorItems = remainingPool.slice(processedCount);
  const hasMore = remainingAfterCursorItems.length > 0;
  const nextCursor =
    hasMore && lastProcessed
      ? encodeReconcileCursor(lastProcessed.corpus_seq, lastProcessed.created_at, lastProcessed.id)
      : null;
  const remainingFromProcessed = processedCount - reconciledIds.size;
  const nextOffset = hasMore && !decodedCursor ? offset + remainingFromProcessed : null;

  const actualIndexedCount = Math.max(0, params.indexedBatches.length + reconciledCount - removedCount);
  const remainingRemoved = removed.slice(removedCount).map((r) => r.batch_id);

  let nextStatus: 'ready' | 'partial' | 'stale' = 'ready';
  if (params.storageAudit.missingFromStorage.length > 0 || errors.length > 0) {
    nextStatus = 'partial';
  } else if (remainingUnindexedItems.length > 0 || remainingRemoved.length > 0) {
    nextStatus = 'stale';
  }

  const lastReconciledAt = new Date(now()).toISOString();
  const auditSummary = {
    storage_objects_count: params.storageAudit.storageObjectsCount,
    db_total_uploads: params.allUploads.length,
    db_published_uploads: publishedUploads.length,
    db_failed_uploads: params.storageAudit.failedCount,
    db_missing_seq_uploads: params.storageAudit.missingSeqCount,
    indexed_archives_count: actualIndexedCount,
    missing_from_storage_count: params.storageAudit.missingFromStorage.length,
    orphaned_storage_objects_count: params.storageAudit.orphanedStorage.length,
    orphaned_storage_objects: params.storageAudit.orphanedStorage.slice(0, 100),
  };

  const remainingUnindexedIds = remainingUnindexedItems.map((u) => u.batch_id);

  await params.adapter.saveReconciliationState({
    index_status: nextStatus,
    last_reconciled_at: lastReconciledAt,
    storage_objects_count: params.storageAudit.storageObjectsCount,
    indexed_archives_count: actualIndexedCount,
    missing_archives: params.storageAudit.missingFromStorage,
    unindexed_archives: remainingUnindexedIds,
    removed_archives: remainingRemoved,
    audit_summary: auditSummary,
  });

  const elapsedMs = Math.max(0, now() - startedAt);
  console.log(
    `[reconcile] done processed=${processedCount} reconciled=${reconciledCount} skipped=${skippedCount} errors=${errors.length} remaining=${remainingUnindexedItems.length} has_more=${hasMore} timed_out_early=${timedOutEarly} elapsed_ms=${elapsedMs}`
  );

  return {
    ok: true,
    index_status: nextStatus,
    last_reconciled_at: lastReconciledAt,
    limit,
    processed_count: processedCount,
    reconciled_count: reconciledCount,
    skipped_count: skippedCount,
    removed_count: removedCount,
    remaining_unindexed: remainingUnindexedItems.length,
    unindexed_count: remainingUnindexedItems.length,
    remaining_after_cursor: remainingAfterCursorItems.length,
    next_cursor: nextCursor,
    next_offset: nextOffset,
    has_more: hasMore,
    timed_out_early: timedOutEarly,
    elapsed_ms: elapsedMs,
    errors,
    missing_archives: params.storageAudit.missingFromStorage,
    unindexed_archives: remainingUnindexedIds,
    removed_archives: remainingRemoved,
    audit_summary: auditSummary,
  };
}
