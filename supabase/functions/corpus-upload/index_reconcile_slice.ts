import { archiveStorage } from '../_shared/archive_storage.ts';
import { clampReconcileLimit, decodeReconcileCursor, type ReconcileOptions, type ReconcileSummary, type ReconcileUploadRow, runBoundedReconcile } from './reconcile.ts';
import { fetchAllRows, inspectStorageAndUploads } from './storage_inventory.ts';
import { UUID_REGEX } from './upload_http.ts';

export async function fetchUnindexedSlice(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  limit: number,
  cursor: string | null,
  offset: number,
  rangeFilter: { seqMin?: number; seqMax?: number } = {}
): Promise<{
  candidateBatch: ReconcileUploadRow[];
  hasMoreAfterBatch: boolean;
  totalUnindexedBefore: number;
  indexedCountBefore: number;
}> {
  const decoded = cursor ? decodeReconcileCursor(cursor) : null;
  const hasSeqRange =
    (typeof rangeFilter.seqMin === 'number' && Number.isInteger(rangeFilter.seqMin) && rangeFilter.seqMin >= 1) ||
    (typeof rangeFilter.seqMax === 'number' && Number.isInteger(rangeFilter.seqMax) && rangeFilter.seqMax >= 1);

  try {
    const { data: rpcSlice, error: rpcErr } = await supabaseAdmin.rpc('get_unindexed_corpus_uploads', {
      p_limit: limit,
      p_after_seq: decoded?.s ?? null,
      p_after_created_at: decoded?.t ?? null,
      p_after_id: decoded?.i && UUID_REGEX.test(decoded.i) ? decoded.i : null,
      p_offset: decoded ? 0 : offset,
      p_min_seq: typeof rangeFilter.seqMin === 'number' ? rangeFilter.seqMin : null,
      p_max_seq: typeof rangeFilter.seqMax === 'number' ? rangeFilter.seqMax : null,
    });
    if (!rpcErr && rpcSlice && typeof rpcSlice === 'object') {
      const res = rpcSlice as {
        total_unindexed_before?: number;
        indexed_count_before?: number;
        has_more?: boolean;
        rows?: ReconcileUploadRow[];
      };
      return {
        candidateBatch: Array.isArray(res.rows) ? res.rows : [],
        hasMoreAfterBatch: Boolean(res.has_more),
        totalUnindexedBefore: typeof res.total_unindexed_before === 'number' ? res.total_unindexed_before : 0,
        indexedCountBefore: typeof res.indexed_count_before === 'number' ? res.indexed_count_before : 0,
      };
    }
  } catch {
    // Fallback to chunked PostgREST slice lookup if RPC is not yet installed
  }

  let pubCountQ = supabaseAdmin
    .from('corpus_uploads')
    .select('id', { count: 'exact', head: true })
    .eq('is_trashed', false)
    .neq('status', 'failed')
    .not('corpus_seq', 'is', null)
    .gte('corpus_seq', rangeFilter.seqMin ?? 1);
  if (typeof rangeFilter.seqMax === 'number') {
    pubCountQ = pubCountQ.lte('corpus_seq', rangeFilter.seqMax);
  }

  let idxCountQ = supabaseAdmin
    .from('corpus_index_batches')
    .select('batch_id', { count: 'exact', head: true })
    .eq('indexed_active', true);
  if (hasSeqRange) {
    idxCountQ = idxCountQ.gte('published_corpus_seq', rangeFilter.seqMin ?? 1);
    if (typeof rangeFilter.seqMax === 'number') {
      idxCountQ = idxCountQ.lte('published_corpus_seq', rangeFilter.seqMax);
    }
  }

  const [{ count: publishedCountRaw }, { count: indexedCountRaw }] = await Promise.all([
    pubCountQ,
    idxCountQ,
  ]);

  const publishedCount = typeof publishedCountRaw === 'number' ? publishedCountRaw : 0;
  const indexedCount = typeof indexedCountRaw === 'number' ? indexedCountRaw : 0;
  const totalUnindexedBefore = Math.max(0, publishedCount - indexedCount);

  const WINDOW_SIZE = 25;
  const scanStart = Date.now();
  const collected: ReconcileUploadRow[] = [];
  let windowOffset = 0;
  let skippedByOffset = 0;
  let exhausted = false;

  while (collected.length < limit + 1 && Date.now() - scanStart < 2_000) {
    let query = supabaseAdmin
      .from('corpus_uploads')
      .select('id, batch_id, uploaded_by, original_filename, storage_path, sha256, corpus_seq, dataset_name, model_version, file_size_bytes, status, created_at')
      .eq('is_trashed', false)
      .neq('status', 'failed')
      .not('corpus_seq', 'is', null)
      .gte('corpus_seq', rangeFilter.seqMin ?? 1)
      .order('corpus_seq', { ascending: true })
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });

    if (typeof rangeFilter.seqMax === 'number') {
      query = query.lte('corpus_seq', rangeFilter.seqMax);
    }

    if (decoded && typeof decoded.s === 'number') {
      if (decoded.t && decoded.i && UUID_REGEX.test(decoded.i)) {
        const tQuoted = JSON.stringify(decoded.t);
        const iQuoted = JSON.stringify(decoded.i);
        query = query.or(
          `corpus_seq.gt.${decoded.s},and(corpus_seq.eq.${decoded.s},created_at.gt.${tQuoted}),and(corpus_seq.eq.${decoded.s},created_at.eq.${tQuoted},id.gt.${iQuoted})`
        );
      } else {
        query = query.gt('corpus_seq', decoded.s);
      }
    }

    const { data: chunk, error: chunkErr } = await query.range(windowOffset, windowOffset + WINDOW_SIZE - 1);
    if (chunkErr) throw new Error(chunkErr.message || 'Failed fetching upload slice');
    const rows = (chunk ?? []) as ReconcileUploadRow[];
    if (rows.length === 0) {
      exhausted = true;
      break;
    }

    const seqs = Array.from(
      new Set(rows.map((r) => r.corpus_seq).filter((s): s is number => typeof s === 'number'))
    );
    const batchIds = rows.map((r) => r.batch_id);
    const indexedRes = await supabaseAdmin
      .from('corpus_index_batches')
      .select('batch_id, published_corpus_seq, source_sha256, candidate_sha256')
      .eq('indexed_active', true)
      .or(
        [
          seqs.length > 0 ? `published_corpus_seq.in.(${seqs.join(',')})` : null,
          batchIds.length > 0 ? `batch_id.in.(${batchIds.map((id) => JSON.stringify(id)).join(',')})` : null,
        ]
          .filter(Boolean)
          .join(',')
      );

    const indexedSeqSet = new Set<number>();
    const indexedBatchSet = new Set<string>();
    const indexedShaSet = new Set<string>();
    for (const b of (indexedRes.data ?? []) as {
      batch_id: string;
      published_corpus_seq: number | null;
      source_sha256: string;
      candidate_sha256: string | null;
    }[]) {
      indexedBatchSet.add(b.batch_id);
      if (typeof b.published_corpus_seq === 'number') indexedSeqSet.add(b.published_corpus_seq);
      if (b.source_sha256) indexedShaSet.add(b.source_sha256);
      if (b.candidate_sha256) indexedShaSet.add(b.candidate_sha256);
    }

    for (const r of rows) {
      const isIndexed =
        indexedBatchSet.has(r.batch_id) ||
        (typeof r.corpus_seq === 'number' && indexedSeqSet.has(r.corpus_seq)) ||
        (typeof r.sha256 === 'string' && indexedShaSet.has(r.sha256));
      if (isIndexed) continue;

      if (!decoded && skippedByOffset < offset) {
        skippedByOffset += 1;
        continue;
      }
      collected.push(r);
      if (collected.length >= limit + 1) break;
    }

    if (rows.length < WINDOW_SIZE) {
      exhausted = true;
      break;
    }
    windowOffset += WINDOW_SIZE;
  }

  return {
    candidateBatch: collected.slice(0, limit),
    hasMoreAfterBatch: collected.length > limit || (!exhausted && totalUnindexedBefore > collected.length),
    totalUnindexedBefore,
    indexedCountBefore: indexedCount,
  };
}

export async function runSliceReconcile(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  reconcileOptions: ReconcileOptions & { seqMin?: number; seqMax?: number } = {}
): Promise<ReconcileSummary> {
  const limit = clampReconcileLimit(reconcileOptions.limit);
  const slice = await fetchUnindexedSlice(
    supabaseAdmin,
    limit,
    reconcileOptions.cursor ?? null,
    reconcileOptions.offset ?? 0,
    { seqMin: reconcileOptions.seqMin, seqMax: reconcileOptions.seqMax }
  );

  const hasSeqRange =
    typeof reconcileOptions.seqMin === 'number' || typeof reconcileOptions.seqMax === 'number';

  return await runBoundedReconcile(
    {
      candidateBatch: slice.candidateBatch,
      hasMoreAfterBatch: slice.hasMoreAfterBatch,
      totalUnindexedBefore: slice.totalUnindexedBefore,
      indexedCountBefore: slice.indexedCountBefore,
      adapter: {
        downloadArchive: async (storagePath: string) => {
          const { data: blob, error: dlErr } = await archiveStorage(supabaseAdmin).download(storagePath);
          if (dlErr || !blob) {
            return { bytes: null, error: dlErr?.message || 'Missing storage object' };
          }
          return { bytes: new Uint8Array(await blob.arrayBuffer()) };
        },
        commitBaseline: async (payload: Record<string, unknown>) => {
          const { data: rpcRes, error: rpcErr } = await supabaseAdmin.rpc('commit_screened_corpus_batch', {
            p_payload: payload,
          });
          return {
            ok: Boolean(!rpcErr && rpcRes?.ok),
            idempotent: Boolean(rpcRes?.idempotent),
            reason: rpcErr?.message || rpcRes?.message || rpcRes?.code,
          };
        },
        saveReconciliationState: async (patch) => {
          if (hasSeqRange && patch.index_status === 'ready') {
            return;
          }
          await supabaseAdmin.from('corpus_reconciliation_state').update(patch).eq('id', 'primary');
        },
      },
    },
    { concurrency: 3, allowLegacyBaseline: true, ...reconcileOptions }
  );
}

export async function auditStorageAndIndexReadOnly(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): Promise<void> {
  // Prefer pure-SQL Postgres audit RPC so 1M+ rows never transfer into Edge Function memory
  try {
    const { data: rpcRes, error: rpcErr } = await supabaseAdmin.rpc('run_corpus_storage_and_index_audit');
    if (!rpcErr && rpcRes?.ok) {
      return;
    }
  } catch {
    // Fallback below if SQL audit RPC is not yet installed
  }

  const [allUploads, indexedBatches] = await Promise.all([
    fetchAllRows<ReconcileUploadRow & { is_trashed?: boolean }>((from, to) =>
      supabaseAdmin
        .from('corpus_uploads')
        .select('id, batch_id, uploaded_by, original_filename, storage_path, sha256, corpus_seq, dataset_name, model_version, file_size_bytes, status, is_trashed, created_at')
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    ),
    fetchAllRows<{
      batch_id: string;
      source_sha256: string;
      candidate_sha256: string | null;
      published_corpus_seq: number | null;
    }>((from, to) =>
      supabaseAdmin
        .from('corpus_index_batches')
        .select('batch_id, source_sha256, candidate_sha256, published_corpus_seq')
        .eq('indexed_active', true)
        .range(from, to)
    ),
  ]);

  const publishedUploads = allUploads.filter((u) => u.status !== 'failed' && !u.is_trashed);
  const storageAudit = await inspectStorageAndUploads(supabaseAdmin, allUploads);

  const indexedBySeq = new Set(
    indexedBatches
      .map((b) => b.published_corpus_seq)
      .filter((s): s is number => typeof s === 'number')
  );
  const indexedBatchIds = new Set(indexedBatches.map((b) => b.batch_id));
  const indexedShas = new Set(
    indexedBatches.flatMap((b) => [b.source_sha256, b.candidate_sha256].filter((x): x is string => Boolean(x)))
  );
  const publishedSeqs = new Set(
    publishedUploads.map((u) => u.corpus_seq).filter((s): s is number => typeof s === 'number')
  );
  const publishedBatchIds = new Set(publishedUploads.map((u) => u.batch_id));

  const unindexed = publishedUploads.filter(
    (u) =>
      !indexedBatchIds.has(u.batch_id) &&
      (u.corpus_seq === null || !indexedBySeq.has(u.corpus_seq)) &&
      (!u.sha256 || !indexedShas.has(u.sha256))
  );
  const removed = indexedBatches.filter(
    (b) =>
      (b.published_corpus_seq !== null && !publishedSeqs.has(b.published_corpus_seq)) ||
      (b.published_corpus_seq === null && !publishedBatchIds.has(b.batch_id))
  );

  const hasDrift =
    storageAudit.missingFromStorage.length > 0 ||
    unindexed.length > 0 ||
    removed.length > 0 ||
    storageAudit.missingSeqCount > 0;

  const patch: Record<string, unknown> = {
    storage_objects_count: storageAudit.storageObjectsCount,
    indexed_archives_count: indexedBatches.length,
    missing_archives: storageAudit.missingFromStorage,
    audit_summary: {
      storage_objects_count: storageAudit.storageObjectsCount,
      db_total_uploads: allUploads.length,
      db_published_uploads: publishedUploads.length,
      db_failed_uploads: storageAudit.failedCount,
      db_missing_seq_uploads: storageAudit.missingSeqCount,
      indexed_archives_count: indexedBatches.length,
      missing_from_storage_count: storageAudit.missingFromStorage.length,
      orphaned_storage_objects_count: storageAudit.orphanedStorage.length,
      orphaned_storage_objects: storageAudit.orphanedStorage.slice(0, 100),
    },
  };
  if (hasDrift) {
    patch.index_status = storageAudit.missingFromStorage.length > 0 ? 'partial' : 'stale';
    patch.unindexed_archives = unindexed.map((u) => u.batch_id);
    patch.removed_archives = removed.map((r) => r.batch_id);
  }
  await supabaseAdmin.from('corpus_reconciliation_state').update(patch).eq('id', 'primary');
}
