import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  assessDiversityAgainstIndex,
  buildCoverageSnapshot,
  computeZipContentSha256,
  type CoverageTargetRow,
  type ExistingCaseIndexRecord,
  GENERATION_TIP,
  IntakeError,
  MAX_CRAFTLY_UPLOAD_BYTES,
  REPEAT_AUTHOR_MESSAGE,
  screenV21Archive,
  sha256Hex,
} from './static_worker.ts';
import {
  isR12ArchiveBytes,
  R12_FORMAT_VERSION,
  screenR12Archive,
} from './r12_worker.ts';
import { repairSwappedAndAuditMissingStorage } from './storage_swap_repair.ts';
import {
  clampPerItemBudgetMs,
  clampReconcileBudgetMs,
  clampReconcileLimit,
  decodeReconcileCursor,
  type ReconcileOptions,
  type ReconcileSummary,
  type ReconcileUploadRow,
  runBoundedReconcile,
} from './reconcile.ts';

import {
  type DeleteHandlerAdapter,
  type DeleteTargetRow,
  normalizeDeleteUploadIds,
  runBatchDeleteUploads,
} from './delete_handler.ts';
import {
  type QualityStatusHandlerAdapter,
  type QualityStatusTargetRow,
  type QualityStatusValue,
  runBatchQualityStatusUpdate,
  runBatchTrainingStatusUpdate,
  runBatchTrashUploads,
  type TrainingStatusHandlerAdapter,
  type TrainingStatusTargetRow,
  type TrainingStatusValue,
  type TrashHandlerAdapter,
} from './trash_handler.ts';
import {
  type CliKeyRecord,
  type CliKeysAdapter,
  copyOwnedCliKey,
  createAdminCliKey,
  deleteOwnedCliKey,
  listAdminCliKeys,
  revokeOwnedCliKey,
} from './cli_keys_handler.ts';
import {
  buildCanonicalSerialStoragePath,
  finalizeSerialStorageObject,
  parkTrashedStorageObjects,
  realignNonCanonicalStorageBatch,
  type SerialStorageAdapter,
  type SerialStorageTargetRow,
} from './serial_storage.ts';
import {
  listCliBugReports,
  submitCliBugReport,
  updateCliBugReportStatus,
} from './cli_bug_reports.ts';
import {
  captureServerUploadFailure,
  listUploadDiagnostics,
  submitUploadDiagnostic,
  updateUploadDiagnosticStatus,
} from './upload_diagnostics.ts';
import {
  handleCliCommitSignedUpload,
  handleCliPrepareSignedUpload,
  type SignedCliUploadAdapter,
} from './signed_cli_upload.ts';
import { handleDiscardStagedUploads, handleRecoverStagedUploads } from './staged_recovery_handler.ts';
import { r2HealthCheck } from '../_shared/r2_store.ts';
import { handleOffloadArchivesToR2 } from './r2_offload.ts';
import { handleArchiveLinks } from './archive_links_handler.ts';
import { archiveStorage } from '../_shared/archive_storage.ts';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-original-filename, x-dataset-name, x-model-version, x-allow-match-ids, x-quality-notes',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
};

const AUDIT_REF_BUCKET = 'corpus-audit-references';
const MAX_AUDIT_REF_BYTES = 33554432;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function formatSerialFilename(seq: number | null | undefined): string | null {
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq <= 0) return null;
  return `corpus_${String(seq).padStart(6, '0')}.zip`;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_BATCH_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

async function authenticateCaller(
  req: Request,
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): Promise<{ userId: string; isAdmin: boolean; authMethod: 'cli_key' | 'jwt' } | Response> {
  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return jsonResponse({ error: 'Missing Authorization Bearer token.' }, 401);
  }

  const isProfileAdminOrCeo = (
    p: { role?: string | null; is_ceo?: boolean | null; position_title?: string | null } | null | undefined
  ): boolean => {
    const normalizedRole = String(p?.role || '').trim().toLowerCase();
    const normalizedTitle = String(p?.position_title || '').trim().toLowerCase();
    return (
      normalizedRole === 'admin' ||
      Boolean(p?.is_ceo) ||
      normalizedTitle === 'ceo' ||
      normalizedTitle === 'chief executive officer' ||
      normalizedTitle === 'interim ceo'
    );
  };

  // Path 1: Admin CLI API key (`cfk_...`)
  if (token.startsWith('cfk_')) {
    const keyHash = await sha256Hex(token);
    const { data: keyRow, error: keyErr } = await supabaseAdmin
      .from('cli_api_keys')
      .select('id, created_by, is_active, expires_at')
      .eq('key_hash', keyHash)
      .maybeSingle();

    if (keyErr) {
      console.error('[corpus-upload] CLI key lookup error:', keyErr);
      return jsonResponse({ error: 'Failed to authenticate CLI key.' }, 500);
    }
    if (!keyRow || !keyRow.is_active) {
      return jsonResponse({ error: 'Unauthorized or revoked CLI API key.' }, 401);
    }
    if (keyRow.expires_at && new Date(keyRow.expires_at).getTime() < Date.now()) {
      return jsonResponse({ error: 'CLI API key has expired.' }, 401);
    }

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('role, is_ceo, position_title')
      .eq('id', keyRow.created_by)
      .maybeSingle();
    if (!isProfileAdminOrCeo(profile)) {
      return jsonResponse({ error: 'Forbidden: CLI key creator must hold admin or CEO role.' }, 403);
    }

    await supabaseAdmin
      .from('cli_api_keys')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', keyRow.id);

    return { userId: keyRow.created_by, isAdmin: true, authMethod: 'cli_key' };
  }

  // Path 2: Authenticated Supabase User JWT (Contributor or Admin)
  const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !authData?.user) {
    return jsonResponse({ error: 'Invalid or expired authentication session.' }, 401);
  }

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('role, is_ceo, position_title')
    .eq('id', authData.user.id)
    .maybeSingle();
  const isAdmin = isProfileAdminOrCeo(profile);
  return { userId: authData.user.id, isAdmin, authMethod: 'jwt' };
}

async function fetchAllRows<T>(
  // deno-lint-ignore no-explicit-any
  queryFactory: (from: number, to: number) => any,
  pageSize = 1000
): Promise<T[]> {
  const all: T[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await queryFactory(from, from + pageSize - 1);
    if (error) throw new Error(error.message || 'Database pagination failed');
    const batch = (data ?? []) as T[];
    all.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

async function loadCoverageContext(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  options: { limit?: number; afterFamily?: string; afterDomain?: string } = {}
) {
  const [rpcCoverage, recState] = await Promise.all([
    supabaseAdmin.rpc('get_corpus_coverage_snapshot', {
      p_limit: options.limit ?? 12,
      p_after_family: options.afterFamily ?? '',
      p_after_domain: options.afterDomain ?? '',
    }),
    supabaseAdmin
      .from('corpus_reconciliation_state')
      .select('*')
      .eq('id', 'primary')
      .maybeSingle(),
  ]);

  if (!rpcCoverage.error && rpcCoverage.data && typeof rpcCoverage.data === 'object') {
    const coverage = rpcCoverage.data as ReturnType<typeof buildCoverageSnapshot>;
    const stateRow = recState.data ?? {
      index_status: 'ready',
      last_reconciled_at: null,
      storage_objects_count: 0,
      indexed_archives_count: coverage.archives,
      missing_archives: [],
      unindexed_archives: [],
      removed_archives: [],
      audit_summary: {},
    };
    return { coverage, stateRow };
  }

  const [targets, activeBatches, cases] = await Promise.all([
    fetchAllRows<{ id: string; where_clause: Record<string, string>; min_roots: number }>(
      (from, to) =>
        supabaseAdmin.from('corpus_coverage_targets').select('id, where_clause, min_roots').range(from, to)
    ),
    fetchAllRows<{ batch_id: string }>(
      (from, to) =>
        supabaseAdmin
          .from('corpus_index_batches')
          .select('batch_id')
          .eq('indexed_active', true)
          .range(from, to)
    ),
    fetchAllRows<{
      cid: string;
      is_root: boolean;
      norm_sha256: string;
      track: string;
      language: string;
      difficulty: string;
      family: string;
      domain: string;
      keywords: string[];
    }>((from, to) =>
      supabaseAdmin
        .from('corpus_index_cases')
        .select('cid, is_root, norm_sha256, track, language, difficulty, family, domain, keywords')
        .range(from, to)
    ),
  ]);

  const coverage = buildCoverageSnapshot(cases, targets as CoverageTargetRow[], activeBatches.length, options);
  const stateRow = recState.data ?? {
    index_status: 'ready',
    last_reconciled_at: null,
    storage_objects_count: 0,
    indexed_archives_count: activeBatches.length,
    missing_archives: [],
    unindexed_archives: [],
    removed_archives: [],
    audit_summary: {},
  };
  return { coverage, stateRow };
}

async function listAllBucketObjects(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  bucket: string
): Promise<string[]> {
  const paths: string[] = [];
  const queue: string[] = [''];
  while (queue.length > 0) {
    const prefix = queue.shift() as string;
    let offset = 0;
    while (true) {
      const { data, error } = await supabaseAdmin.storage.from(bucket).list(prefix, {
        limit: 1000,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });
      if (error || !Array.isArray(data) || data.length === 0) break;
      for (const entry of data as { id: string | null; name: string }[]) {
        if (!entry.name || entry.name === '.emptyFolderPlaceholder') continue;
        const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.id === null) {
          queue.push(fullPath);
        } else {
          paths.push(fullPath);
        }
      }
      if (data.length < 1000) break;
      offset += 1000;
    }
  }
  return paths;
}

async function inspectStorageAndUploads(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  allUploads: {
    id: string;
    batch_id: string;
    storage_path: string;
    corpus_seq: number | null;
    status: string;
    is_trashed?: boolean;
  }[]
) {
  const publishedUploads = allUploads.filter((u) => u.status !== 'failed' && !u.is_trashed);
  const failedCount = allUploads.length - publishedUploads.length;
  const missingSeqCount = publishedUploads.filter(
    (u) => typeof u.corpus_seq !== 'number' || u.corpus_seq < 1
  ).length;

  try {
    const { data: rpcAudit, error: rpcErr } = await supabaseAdmin.rpc('get_corpus_storage_audit');
    if (!rpcErr && rpcAudit && typeof rpcAudit === 'object') {
      const a = rpcAudit as {
        storage_objects_count?: number;
        missing_from_storage?: { batch_id: string; corpus_seq: number | null; storage_path: string }[];
        orphaned_storage_objects?: { storage_path: string; created_at?: string }[];
      };
      return {
        storageObjectsCount: a.storage_objects_count ?? 0,
        failedCount,
        missingSeqCount,
        missingFromStorage: Array.isArray(a.missing_from_storage) ? a.missing_from_storage : [],
        orphanedStorage: Array.isArray(a.orphaned_storage_objects) ? a.orphaned_storage_objects : [],
      };
    }
  } catch {
    // Fallback to Storage list API below if RPC is not installed yet
  }

  const bucketPaths = await listAllBucketObjects(supabaseAdmin, 'corpus-archives');
  const bucketSet = new Set(bucketPaths);
  const allDbPaths = new Set(allUploads.map((u) => u.storage_path));

  const missingFromStorage = publishedUploads
    .filter((u) => !bucketSet.has(u.storage_path))
    .map((u) => ({
      batch_id: u.batch_id,
      corpus_seq: u.corpus_seq,
      storage_path: u.storage_path,
    }));
  const orphanedStorage = bucketPaths
    .filter((p) => !allDbPaths.has(p))
    .map((p) => ({ storage_path: p }));

  return {
    storageObjectsCount: bucketPaths.length,
    failedCount,
    missingSeqCount,
    missingFromStorage,
    orphanedStorage,
  };
}

async function fetchUnindexedSlice(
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

async function runSliceReconcile(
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

async function auditStorageAndIndexReadOnly(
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

async function listContributorsSummary(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
) {
  const fetchStatsByUser = async () => {
    const statsByUser = new Map<string, { upload_count: number; total_size_bytes: number }>();
    try {
      const { data, error } = await supabaseAdmin.rpc('get_corpus_contributor_stats');
      if (!error && Array.isArray(data)) {
        for (const row of data as {
          uploaded_by?: string | null;
          upload_count?: number | string | null;
          total_size_bytes?: number | string | null;
        }[]) {
          if (!row.uploaded_by) continue;
          statsByUser.set(row.uploaded_by, {
            upload_count: Number(row.upload_count || 0),
            total_size_bytes: Number(row.total_size_bytes || 0),
          });
        }
        return statsByUser;
      }
    } catch {
      // Fallback to direct row scan if RPC is not yet deployed
    }

    const uploadRows = await fetchAllRows<{ uploaded_by: string | null; file_size_bytes: number | null }>(
      (from, to) =>
        supabaseAdmin
          .from('corpus_uploads')
          .select('uploaded_by, file_size_bytes')
          .eq('is_trashed', false)
          .range(from, to)
    );
    for (const row of uploadRows) {
      if (!row.uploaded_by) continue;
      const prev = statsByUser.get(row.uploaded_by) ?? { upload_count: 0, total_size_bytes: 0 };
      prev.upload_count += 1;
      prev.total_size_bytes += Number(row.file_size_bytes || 0);
      statsByUser.set(row.uploaded_by, prev);
    }
    return statsByUser;
  };

  const fetchAuthUsersDirectory = async () => {
    const emailById = new Map<string, string>();
    const metaNameById = new Map<string, string>();
    let page = 1;
    while (true) {
      const { data: usersPage, error: usersErr } = await supabaseAdmin.auth.admin.listUsers({
        page,
        perPage: 1000,
      });
      if (usersErr) {
        throw new Error(usersErr.message || 'Failed to list auth users');
      }
      const users = usersPage?.users ?? [];
      for (const u of users) {
        if (u.email) emailById.set(u.id, u.email);
        const metaName =
          typeof u.user_metadata?.full_name === 'string' ? u.user_metadata.full_name.trim() : '';
        if (metaName) metaNameById.set(u.id, metaName);
      }
      if (users.length < 1000) break;
      page += 1;
    }
    return { emailById, metaNameById };
  };

  const [profilesRes, statsByUser] = await Promise.all([
    supabaseAdmin.from('profiles').select('id, email, full_name, avatar_url, role, created_at'),
    fetchStatsByUser(),
  ]);

  if (profilesRes.error) {
    throw new Error(profilesRes.error.message || 'Failed to load profiles');
  }

  const profileRows = (profilesRes.data ?? []) as {
    id: string;
    email?: string | null;
    full_name: string | null;
    avatar_url?: string | null;
    role: string;
  }[];
  const profileIdsWithEmail = new Set(
    profileRows.filter((p) => typeof p.email === 'string' && p.email.trim().length > 0).map((p) => p.id)
  );
  const needsAuthFallback =
    profileRows.some((p) => !profileIdsWithEmail.has(p.id)) ||
    Array.from(statsByUser.keys()).some((uid) => !profileIdsWithEmail.has(uid));

  const authDirectory = needsAuthFallback
    ? await fetchAuthUsersDirectory().catch(() => ({
        emailById: new Map<string, string>(),
        metaNameById: new Map<string, string>(),
      }))
    : { emailById: new Map<string, string>(), metaNameById: new Map<string, string>() };

  const { emailById, metaNameById } = authDirectory;

  const contributorsById = new Map<
    string,
    {
      id: string;
      email: string | null;
      full_name: string | null;
      avatar_url: string | null;
      role: string;
      is_admin: boolean;
      upload_count: number;
      total_size_bytes: number;
    }
  >();

  for (const p of profileRows) {
    const stats = statsByUser.get(p.id) ?? { upload_count: 0, total_size_bytes: 0 };
    const normalizedRole = String(p.role || 'contributor').trim().toLowerCase();
    contributorsById.set(p.id, {
      id: p.id,
      email: (typeof p.email === 'string' && p.email.trim()) || emailById.get(p.id) || null,
      full_name: p.full_name || metaNameById.get(p.id) || null,
      avatar_url: p.avatar_url ?? null,
      role: normalizedRole,
      is_admin: normalizedRole === 'admin',
      upload_count: stats.upload_count,
      total_size_bytes: stats.total_size_bytes,
    });
  }

  for (const [uid, stats] of statsByUser.entries()) {
    if (!contributorsById.has(uid)) {
      contributorsById.set(uid, {
        id: uid,
        email: emailById.get(uid) ?? null,
        full_name: metaNameById.get(uid) ?? null,
        avatar_url: null,
        role: 'contributor',
        is_admin: false,
        upload_count: stats.upload_count,
        total_size_bytes: stats.total_size_bytes,
      });
    }
  }

  return Array.from(contributorsById.values()).sort((a, b) => {
    if (b.upload_count !== a.upload_count) return b.upload_count - a.upload_count;
    return (a.full_name || a.email || a.id).localeCompare(b.full_name || b.email || b.id);
  });
}

async function listPublicLeaderboardEntries(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
) {
  // Primary path: read trigger-maintained RPC or leaderboard table (both Admins & Contributors)
  const [rpcRes, tableRes] = await Promise.all([
    supabaseAdmin.rpc('get_corpus_leaderboard'),
    supabaseAdmin
      .from('corpus_leaderboard_stats')
      .select(
        'user_id, display_name, avatar_url, position_title, active_count, training_count, completed_count, qc_passed_count, total_size_bytes, last_upload_at, updated_at'
      )
      .gt('active_count', 0)
      .order('active_count', { ascending: false })
      .order('completed_count', { ascending: false })
      .order('total_size_bytes', { ascending: false }),
  ]);

  if (!rpcRes.error && Array.isArray(rpcRes.data)) {
    return rpcRes.data;
  }

  if (!tableRes.error && Array.isArray(tableRes.data)) {
    return tableRes.data;
  }

  // Fallback path (before SQL migration is applied): aggregate all active uploaders without email PII
  const [profilesRes, statsRpcRes] = await Promise.all([
    supabaseAdmin.from('profiles').select('id, full_name, avatar_url, position_title, role'),
    supabaseAdmin.rpc('get_corpus_contributor_stats'),
  ]);

  const profileById = new Map<
    string,
    { full_name: string | null; avatar_url: string | null; position_title: string | null; role: string }
  >();
  for (const p of (profilesRes.data ?? []) as {
    id: string;
    full_name?: string | null;
    avatar_url?: string | null;
    position_title?: string | null;
    role?: string | null;
  }[]) {
    const normalizedRole = String(p.role || 'contributor').trim().toLowerCase();
    profileById.set(p.id, {
      full_name: p.full_name ?? null,
      avatar_url: p.avatar_url ?? null,
      position_title: p.position_title ?? null,
      role: normalizedRole,
    });
  }

  if (!statsRpcRes.error && Array.isArray(statsRpcRes.data)) {
    return (statsRpcRes.data as {
      uploaded_by?: string | null;
      upload_count?: number | string | null;
      total_size_bytes?: number | string | null;
    }[])
      .filter((r) => Boolean(r.uploaded_by) && Number(r.upload_count || 0) > 0)
      .map((r) => {
        const uid = String(r.uploaded_by);
        const prof = profileById.get(uid);
        const role = prof?.role === 'admin' ? 'admin' : 'contributor';
        return {
          user_id: uid,
          display_name: prof?.full_name?.trim() || 'Contributor',
          avatar_url: prof?.avatar_url ?? null,
          position_title: prof?.position_title?.trim() || (role === 'admin' ? 'Admin' : 'Contributor'),
          role,
          active_count: Number(r.upload_count || 0),
          training_count: 0,
          completed_count: 0,
          qc_passed_count: 0,
          total_size_bytes: Number(r.total_size_bytes || 0),
          last_upload_at: null,
          updated_at: new Date().toISOString(),
        };
      });
  }

  const uploadRows = await fetchAllRows<{
    uploaded_by: string | null;
    file_size_bytes: number | null;
    status: string | null;
    training_status: string | null;
    quality_status: string | null;
    created_at: string | null;
  }>((from, to) =>
    supabaseAdmin
      .from('corpus_uploads')
      .select('uploaded_by, file_size_bytes, status, training_status, quality_status, created_at')
      .eq('is_trashed', false)
      .neq('status', 'failed')
      .range(from, to)
  );

  const byUser = new Map<
    string,
    {
      active_count: number;
      training_count: number;
      completed_count: number;
      qc_passed_count: number;
      total_size_bytes: number;
      last_upload_at: string | null;
    }
  >();

  for (const row of uploadRows) {
    if (!row.uploaded_by) continue;
    const prev = byUser.get(row.uploaded_by) ?? {
      active_count: 0,
      training_count: 0,
      completed_count: 0,
      qc_passed_count: 0,
      total_size_bytes: 0,
      last_upload_at: null,
    };
    prev.active_count += 1;
    if (row.training_status === 'in_training') prev.training_count += 1;
    if (row.training_status === 'completed' || row.status === 'completed') prev.completed_count += 1;
    if (row.quality_status === 'quality_passed') prev.qc_passed_count += 1;
    prev.total_size_bytes += Number(row.file_size_bytes || 0);
    if (row.created_at && (!prev.last_upload_at || row.created_at > prev.last_upload_at)) {
      prev.last_upload_at = row.created_at;
    }
    byUser.set(row.uploaded_by, prev);
  }

  return Array.from(byUser.entries())
    .map(([uid, stats]) => {
      const prof = profileById.get(uid);
      const role = prof?.role === 'admin' ? 'admin' : 'contributor';
      return {
        user_id: uid,
        display_name: prof?.full_name?.trim() || 'Contributor',
        avatar_url: prof?.avatar_url ?? null,
        position_title: prof?.position_title?.trim() || (role === 'admin' ? 'Admin' : 'Contributor'),
        role,
        ...stats,
        updated_at: new Date().toISOString(),
      };
    })
    .sort((a, b) => b.active_count - a.active_count || b.total_size_bytes - a.total_size_bytes);
}

function createSupabaseTrashAdapter(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): TrashHandlerAdapter {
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
    async updateTrashState(uploadIds: string[], actorId: string, isTrashed: boolean) {
      const { data, error } = await supabaseAdmin.rpc('trash_corpus_uploads_batch', {
        p_upload_ids: uploadIds,
        p_actor_id: actorId,
        p_is_trashed: isTrashed,
      });
      if (error) {
        throw new Error(error.message || 'Database trash update RPC failed');
      }
      const res = (data ?? {}) as {
        updated_ids?: string[];
        updated_count?: number;
        index_batches_updated_count?: number;
      };
      return {
        updatedIds: Array.isArray(res.updated_ids) ? res.updated_ids : [],
        updatedCount: Number(res.updated_count || 0),
        indexBatchesUpdatedCount: Number(res.index_batches_updated_count || 0),
      };
    },
  };
}

function createSupabaseTrainingStatusAdapter(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): TrainingStatusHandlerAdapter {
  return {
    async fetchTargetUploads(uploadIds: string[]): Promise<TrainingStatusTargetRow[]> {
      const { data, error } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id, uploaded_by, storage_path, original_filename, status, is_trashed, training_status')
        .in('id', uploadIds);
      if (error) {
        throw new Error(error.message || 'Failed to query target uploads');
      }
      return (data ?? []) as TrainingStatusTargetRow[];
    },
    async updateTrainingStatus(
      uploadIds: string[],
      actorId: string,
      trainingStatus: TrainingStatusValue
    ) {
      const { data, error } = await supabaseAdmin.rpc('set_corpus_training_status_batch', {
        p_upload_ids: uploadIds,
        p_actor_id: actorId,
        p_training_status: trainingStatus,
      });
      if (error) {
        throw new Error(error.message || 'Database training status update RPC failed');
      }
      const res = (data ?? {}) as {
        updated_ids?: string[];
        updated_count?: number;
      };
      return {
        updatedIds: Array.isArray(res.updated_ids) ? res.updated_ids : [],
        updatedCount: Number(res.updated_count || 0),
      };
    },
  };
}

function createSupabaseQualityStatusAdapter(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): QualityStatusHandlerAdapter {
  return {
    async fetchTargetUploads(uploadIds: string[]): Promise<QualityStatusTargetRow[]> {
      const { data, error } = await supabaseAdmin
        .from('corpus_uploads')
        .select(
          'id, uploaded_by, storage_path, original_filename, status, is_trashed, in_quality_queue, quality_status, training_status'
        )
        .in('id', uploadIds);
      if (error) {
        throw new Error(error.message || 'Failed to query target uploads');
      }
      return (data ?? []) as QualityStatusTargetRow[];
    },
    async updateQualityStatus({
      uploadIds,
      actorId,
      inQualityQueue,
      qualityStatus,
      qualityNotes,
      updateNotes,
    }: {
      uploadIds: string[];
      actorId: string;
      inQualityQueue: boolean | null;
      qualityStatus: QualityStatusValue | null;
      qualityNotes: string | null;
      updateNotes: boolean;
    }) {
      const { data, error } = await supabaseAdmin.rpc('set_corpus_quality_status_batch', {
        p_upload_ids: uploadIds,
        p_actor_id: actorId,
        p_in_quality_queue: inQualityQueue,
        p_quality_status: qualityStatus,
        p_quality_notes: qualityNotes,
        p_update_notes: updateNotes,
      });
      if (error) {
        throw new Error(error.message || 'Database quality status update RPC failed');
      }
      const res = (data ?? {}) as {
        updated_ids?: string[];
        updated_count?: number;
      };
      return {
        updatedIds: Array.isArray(res.updated_ids) ? res.updated_ids : [],
        updatedCount: Number(res.updated_count || 0),
      };
    },
  };
}

/** Renames a recovered upload to its serial file name (staged-upload recovery). */
// deno-lint-ignore no-explicit-any
function finalizeForRecovery(supabaseAdmin: any) {
  return async (uploadId: string) => {
    const r = await finalizeSerialStorageObject(createSupabaseSerialStorageAdapter(supabaseAdmin), uploadId);
    return { ok: r.ok, corpus_seq: r.corpus_seq, error: r.error };
  };
}

function createSupabaseSerialStorageAdapter(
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
const POST_MUTATION_ALIGNMENT_LIMIT = 40;

async function runBoundedStorageAlignment(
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

function createSupabaseDeleteAdapter(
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

function createSupabaseCliKeysAdapter(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): CliKeysAdapter {
  return {
    async listKeys(): Promise<CliKeyRecord[]> {
      const { data, error } = await supabaseAdmin
        .from('cli_api_keys')
        .select('id, name, key_prefix, created_by, is_active, last_used_at, expires_at, created_at')
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message || 'Failed to load CLI keys');
      return (data ?? []) as CliKeyRecord[];
    },
    async listOwnerSecretKeyIds(ownerId: string): Promise<string[]> {
      const { data, error } = await supabaseAdmin
        .from('cli_api_key_secrets')
        .select('key_id')
        .eq('created_by', ownerId);
      if (error) throw new Error(error.message || 'Failed to inspect owner CLI key vault');
      return ((data ?? []) as { key_id: string }[]).map((r) => r.key_id);
    },
    async getOwnerDirectory(ownerIds: string[]) {
      const map = new Map<string, { full_name: string | null; email: string | null }>();
      if (ownerIds.length === 0) return map;
      const { data: profilesData } = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, email')
        .in('id', ownerIds);
      const nameById = new Map<string, string | null>();
      const missingEmailIds = new Set<string>(ownerIds);
      for (const p of (profilesData ?? []) as {
        id: string;
        full_name: string | null;
        email?: string | null;
      }[]) {
        nameById.set(p.id, p.full_name);
        const profileEmail = typeof p.email === 'string' && p.email.trim() ? p.email.trim() : null;
        if (profileEmail) {
          map.set(p.id, { full_name: p.full_name, email: profileEmail });
          missingEmailIds.delete(p.id);
        }
      }
      if (missingEmailIds.size > 0) {
        try {
          let page = 1;
          while (true) {
            const { data: usersPage } = await supabaseAdmin.auth.admin.listUsers({
              page,
              perPage: 1000,
            });
            const users = usersPage?.users ?? [];
            for (const u of users) {
              if (missingEmailIds.has(u.id)) {
                const metaName =
                  typeof u.user_metadata?.full_name === 'string' ? u.user_metadata.full_name.trim() : null;
                map.set(u.id, {
                  full_name: nameById.get(u.id) ?? metaName ?? null,
                  email: u.email ?? null,
                });
                missingEmailIds.delete(u.id);
              }
            }
            if (users.length < 1000 || missingEmailIds.size === 0) break;
            page += 1;
          }
        } catch {
          // Non-fatal: fall back to profile name without blocking CLI key listing
        }
      }
      for (const id of ownerIds) {
        if (!map.has(id)) {
          map.set(id, { full_name: nameById.get(id) ?? null, email: null });
        }
      }
      return map;
    },
    async insertKey(params) {
      const { data, error } = await supabaseAdmin
        .from('cli_api_keys')
        .insert([
          {
            name: params.name,
            key_prefix: params.key_prefix,
            key_hash: params.key_hash,
            created_by: params.created_by,
            is_active: true,
          },
        ])
        .select('id, name, key_prefix, created_by, is_active, last_used_at, expires_at, created_at')
        .single();
      if (error || !data) throw new Error(error?.message || 'Failed to insert CLI key');
      return data as CliKeyRecord;
    },
    async insertKeySecret(params) {
      const { error } = await supabaseAdmin.from('cli_api_key_secrets').insert([
        {
          key_id: params.key_id,
          created_by: params.created_by,
          encrypted_token: params.encrypted_token,
        },
      ]);
      if (error) throw new Error(error.message || 'Failed to persist CLI key secret');
    },
    async getKeyById(keyId: string): Promise<CliKeyRecord | null> {
      const { data, error } = await supabaseAdmin
        .from('cli_api_keys')
        .select('id, name, key_prefix, created_by, is_active, last_used_at, expires_at, created_at')
        .eq('id', keyId)
        .maybeSingle();
      if (error) throw new Error(error.message || 'Failed to lookup CLI key');
      return (data as CliKeyRecord | null) ?? null;
    },
    async getEncryptedToken(keyId: string, ownerId: string): Promise<string | null> {
      const { data, error } = await supabaseAdmin
        .from('cli_api_key_secrets')
        .select('encrypted_token')
        .eq('key_id', keyId)
        .eq('created_by', ownerId)
        .maybeSingle();
      if (error) throw new Error(error.message || 'Failed to read encrypted CLI key');
      return (data as { encrypted_token?: string } | null)?.encrypted_token ?? null;
    },
    async revokeKey(keyId: string): Promise<boolean> {
      const { error } = await supabaseAdmin
        .from('cli_api_keys')
        .update({ is_active: false })
        .eq('id', keyId);
      if (error) throw new Error(error.message || 'Failed to revoke CLI key');
      return true;
    },
    async deleteKey(keyId: string): Promise<boolean> {
      const { error } = await supabaseAdmin.from('cli_api_keys').delete().eq('id', keyId);
      if (error) throw new Error(error.message || 'Failed to delete CLI key');
      return true;
    },
  };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'DELETE') {
    return jsonResponse(
      { code: 'method_not_allowed', allow: ['GET', 'POST', 'DELETE'], training_authorized: false },
      405
    );
  }

  // deno-lint-ignore no-explicit-any
  let activeAdmin: any = null;
  let activeCaller: { userId: string; isAdmin: boolean; authMethod: string } | null = null;
  let activeAction = '';

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Server missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' }, 500);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    activeAdmin = supabaseAdmin;

    // pg_cron: recover browser uploads whose commit never happened (no user session).
    const recoverySecret = req.headers.get('x-recovery-secret');
    const scheduledAction = new URL(req.url).searchParams.get('action');
    if (
      req.method === 'POST' &&
      recoverySecret &&
      (scheduledAction === 'recover_staged_uploads' || scheduledAction === 'offload_archives_to_r2')
    ) {
      const { data: valid } = await supabaseAdmin.rpc('verify_staged_recovery_secret', { p_secret: recoverySecret });
      if (valid !== true) return jsonResponse({ error: 'Forbidden' }, 403);
      if (scheduledAction === 'offload_archives_to_r2') {
        return jsonResponse(await handleOffloadArchivesToR2(supabaseAdmin, {}, true), 200);
      }
      return jsonResponse(await handleRecoverStagedUploads(supabaseAdmin, finalizeForRecovery(supabaseAdmin), {}, true), 200);
    }

    const caller = await authenticateCaller(req, supabaseAdmin);
    if (caller instanceof Response) return caller;
    activeCaller = caller;

    const url = new URL(req.url);
    const maxUploadBytes = Number(Deno.env.get('CRAFTLY_MAX_UPLOAD_BYTES') || MAX_CRAFTLY_UPLOAD_BYTES) || MAX_CRAFTLY_UPLOAD_BYTES;
    const action = url.searchParams.get('action')?.trim().toLowerCase() || '';
    activeAction = action;

    if (
      req.method === 'DELETE' &&
      action !== 'delete' &&
      action !== 'cli_keys_delete' &&
      action !== 'audit_reference' &&
      action !== 'audit_reference_delete'
    ) {
      return jsonResponse(
        { code: 'method_not_allowed', allow: ['GET', 'POST'], training_authorized: false },
        405
      );
    }

    // -------------------------------------------------------------------------
    // GET /functions/v1/corpus-upload?action=cli_keys -> Admin CLI key list (owner flags, no secrets)
    // -------------------------------------------------------------------------
    if (req.method === 'GET' && action === 'cli_keys') {
      if (!caller.isAdmin || caller.authMethod !== 'jwt') {
        return jsonResponse(
          { error: 'Forbidden: CLI key management requires an authenticated admin user session.' },
          403
        );
      }
      const res = await listAdminCliKeys(createSupabaseCliKeysAdapter(supabaseAdmin), {
        callerUserId: caller.userId,
        isAdmin: caller.isAdmin,
      });
      return jsonResponse(res.body, res.httpStatus);
    }

    // -------------------------------------------------------------------------
    // GET /functions/v1/corpus-upload?action=contributors -> Admin contributor directory
    // -------------------------------------------------------------------------
    if (req.method === 'GET' && action === 'contributors') {
      if (!caller.isAdmin) {
        return jsonResponse({ error: 'Forbidden: contributor directory requires admin role.' }, 403);
      }
      const contributors = await listContributorsSummary(supabaseAdmin);
      return jsonResponse({ contributors });
    }

    // -------------------------------------------------------------------------
    // GET /functions/v1/corpus-upload?action=leaderboard -> Live corpus leaderboard (all authenticated users)
    // -------------------------------------------------------------------------
    if (req.method === 'GET' && action === 'leaderboard') {
      const entries = await listPublicLeaderboardEntries(supabaseAdmin);
      return jsonResponse({ entries });
    }

    // -------------------------------------------------------------------------
    // GET|POST /functions/v1/corpus-upload?action=cli_bug_report|cli_bug_reports|cli_bug_report_update
    // Corpus CLI bug submission, listing, and admin/CEO status triage backed by workspace_feedback
    // -------------------------------------------------------------------------
    if (req.method === 'GET' && action === 'cli_bug_reports') {
      const status = url.searchParams.get('status');
      const limit = Number(url.searchParams.get('limit') || '25');
      const includeAll = url.searchParams.get('all') === '1' || url.searchParams.get('all') === 'true';
      const res = await listCliBugReports(supabaseAdmin, { status, limit, includeAll });
      return jsonResponse(res.body, res.httpStatus);
    }

    if (req.method === 'POST' && (action === 'cli_bug_report' || action === 'cli_bug_report_update')) {
      let bodyParams: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            bodyParams = parsed as Record<string, unknown>;
          }
        }
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }

      const res =
        action === 'cli_bug_report'
          ? await submitCliBugReport(supabaseAdmin, caller, bodyParams)
          : await updateCliBugReportStatus(supabaseAdmin, caller, bodyParams);
      return jsonResponse(res.body, res.httpStatus);
    }

    // -------------------------------------------------------------------------
    // GET|POST /functions/v1/corpus-upload?action=upload_diagnostics|upload_diagnostics_report|upload_diagnostics_update
    // Automated upload failure telemetry & admin triage queue
    // -------------------------------------------------------------------------
    if (req.method === 'GET' && action === 'upload_diagnostics') {
      const res = await listUploadDiagnostics(supabaseAdmin, caller, {
        status: url.searchParams.get('status'),
        stage: url.searchParams.get('stage'),
        source: url.searchParams.get('source'),
        limit: Number(url.searchParams.get('limit') || '30'),
      });
      return jsonResponse(res.body, res.httpStatus);
    }

    if (
      req.method === 'POST' &&
      (action === 'upload_diagnostics_report' || action === 'upload_diagnostics_update')
    ) {
      let bodyParams: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            bodyParams = parsed as Record<string, unknown>;
          }
        }
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }

      const res =
        action === 'upload_diagnostics_report'
          ? await submitUploadDiagnostic(supabaseAdmin, caller, bodyParams)
          : await updateUploadDiagnosticStatus(supabaseAdmin, caller, bodyParams);
      return jsonResponse(res.body, res.httpStatus);
    }

    // -------------------------------------------------------------------------
    // GET|POST|DELETE /functions/v1/corpus-upload?action=audit_reference|audit_reference_delete
    // Admin-only isolated reference ZIP management (`audit_reference_archives` + `corpus-audit-references`)
    // -------------------------------------------------------------------------
    if (action === 'audit_reference' || action === 'audit_reference_delete') {
      if (!caller.isAdmin) {
        return jsonResponse(
          { error: 'Forbidden: admin access is required to manage Audit Reference archives.' },
          403
        );
      }

      if (action === 'audit_reference_delete' || req.method === 'DELETE') {
        if (req.method !== 'POST' && req.method !== 'DELETE') {
          return jsonResponse({ code: 'method_not_allowed', allow: ['POST', 'DELETE'] }, 405);
        }
        const { data: existingRefs, error: listErr } = await supabaseAdmin
          .from('audit_reference_archives')
          .select('id, storage_path')
          .eq('is_active', true);
        if (listErr) {
          return jsonResponse({ error: listErr.message }, 500);
        }
        const rows = (existingRefs ?? []) as { id: string; storage_path: string }[];
        const paths = rows.map((r) => r.storage_path).filter(Boolean);
        if (paths.length > 0) {
          await supabaseAdmin.storage.from(AUDIT_REF_BUCKET).remove(paths);
        }
        if (rows.length > 0) {
          const { error: delErr } = await supabaseAdmin
            .from('audit_reference_archives')
            .delete()
            .in('id', rows.map((r) => r.id));
          if (delErr) {
            return jsonResponse({ error: delErr.message }, 500);
          }
        }
        return jsonResponse({ ok: true, deleted_count: rows.length, reference: null });
      }

      if (req.method === 'GET') {
        const { data: refRow, error: refErr } = await supabaseAdmin
          .from('audit_reference_archives')
          .select('id, uploaded_by, original_filename, storage_path, file_size_bytes, sha256, mime_type, notes, is_active, created_at, updated_at')
          .eq('is_active', true)
          .maybeSingle();
        if (refErr) {
          return jsonResponse({ error: refErr.message }, 500);
        }
        if (!refRow) {
          return jsonResponse({ ok: true, reference: null });
        }
        const { data: signedData } = await supabaseAdmin.storage
          .from(AUDIT_REF_BUCKET)
          .createSignedUrl(refRow.storage_path, 120);
        return jsonResponse({
          ok: true,
          reference: {
            ...refRow,
            download_url: signedData?.signedUrl ?? null,
            expires_in_seconds: signedData?.signedUrl ? 120 : null,
          },
        });
      }

      if (req.method !== 'POST') {
        return jsonResponse({ code: 'method_not_allowed', allow: ['GET', 'POST', 'DELETE'] }, 405);
      }

      const contentType = (req.headers.get('content-type') || '').toLowerCase();
      let originalFilename =
        req.headers.get('x-original-filename')?.trim() ||
        url.searchParams.get('filename')?.trim() ||
        'reference-corpus.zip';
      let notes: string | null =
        req.headers.get('x-quality-notes')?.trim() ||
        url.searchParams.get('notes')?.trim() ||
        null;
      let zipBytes: Uint8Array;

      if (contentType.includes('application/json')) {
        let bodyParams: Record<string, unknown> = {};
        try {
          bodyParams = JSON.parse(await req.text()) as Record<string, unknown>;
        } catch {
          return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
        }
        if (typeof bodyParams.original_filename === 'string' && bodyParams.original_filename.trim()) {
          originalFilename = bodyParams.original_filename.trim();
        } else if (typeof bodyParams.filename === 'string' && bodyParams.filename.trim()) {
          originalFilename = bodyParams.filename.trim();
        }
        if (typeof bodyParams.notes === 'string' && bodyParams.notes.trim()) {
          notes = bodyParams.notes.trim();
        }
        const b64 =
          typeof bodyParams.archive_base64 === 'string' ? bodyParams.archive_base64.trim() : '';
        if (!b64) {
          return jsonResponse({ error: 'archive_base64 is required.' }, 400);
        }
        try {
          const bin = atob(b64);
          zipBytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) zipBytes[i] = bin.charCodeAt(i);
        } catch {
          return jsonResponse({ error: 'Invalid base64 archive payload.' }, 400);
        }
      } else {
        zipBytes = new Uint8Array(await req.arrayBuffer());
      }

      const safeFilename =
        originalFilename.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+/, '') ||
        'reference-corpus.zip';
      const normalizedZipFilename = safeFilename.toLowerCase().endsWith('.zip')
        ? safeFilename
        : `${safeFilename}.zip`;

      if (zipBytes.length === 0 || zipBytes.length > MAX_AUDIT_REF_BYTES) {
        return jsonResponse(
          { error: `Reference ZIP size must be between 1 and ${MAX_AUDIT_REF_BYTES} bytes.` },
          400
        );
      }
      if (zipBytes.length < 22 || zipBytes[0] !== 0x50 || zipBytes[1] !== 0x4b) {
        return jsonResponse({ error: 'Uploaded file must be a valid .zip archive.' }, 400);
      }

      const refSha256 = await sha256Hex(zipBytes);
      const storagePath = `references/${crypto.randomUUID()}_${normalizedZipFilename}`;

      const { error: uploadErr } = await supabaseAdmin.storage
        .from(AUDIT_REF_BUCKET)
        .upload(storagePath, zipBytes, {
          contentType: 'application/zip',
          upsert: false,
        });
      if (uploadErr) {
        return jsonResponse(
          { error: `Failed to store reference archive: ${uploadErr.message}` },
          500
        );
      }

      // Remove prior active reference row(s) & old storage files cleanly so only one active reference sits in Audit
      const { data: priorRows } = await supabaseAdmin
        .from('audit_reference_archives')
        .select('id, storage_path')
        .eq('is_active', true);

      if (Array.isArray(priorRows) && priorRows.length > 0) {
        const oldPaths = priorRows
          .map((r: { storage_path?: string }) => r.storage_path)
          .filter((p): p is string => Boolean(p && p !== storagePath));
        await supabaseAdmin
          .from('audit_reference_archives')
          .delete()
          .in(
            'id',
            priorRows.map((r: { id: string }) => r.id)
          );
        if (oldPaths.length > 0) {
          await supabaseAdmin.storage.from(AUDIT_REF_BUCKET).remove(oldPaths);
        }
      }

      const { data: insertedRef, error: insertErr } = await supabaseAdmin
        .from('audit_reference_archives')
        .insert({
          uploaded_by: caller.userId,
          original_filename: normalizedZipFilename,
          storage_path: storagePath,
          file_size_bytes: zipBytes.length,
          sha256: refSha256,
          mime_type: 'application/zip',
          notes: notes ? notes.slice(0, 1000) : null,
          is_active: true,
        })
        .select('id, uploaded_by, original_filename, storage_path, file_size_bytes, sha256, mime_type, notes, is_active, created_at, updated_at')
        .single();

      if (insertErr || !insertedRef) {
        await supabaseAdmin.storage.from(AUDIT_REF_BUCKET).remove([storagePath]);
        return jsonResponse(
          { error: insertErr?.message || 'Failed to record audit reference archive.' },
          500
        );
      }

      await supabaseAdmin.from('corpus_intake_events').insert({
        batch_id: null,
        event_type: 'audit_reference_uploaded',
        actor_id: caller.userId,
        source_sha256: refSha256,
        payload: {
          reference_id: insertedRef.id,
          original_filename: normalizedZipFilename,
          file_size_bytes: zipBytes.length,
        },
      });

      const { data: signedData } = await supabaseAdmin.storage
        .from(AUDIT_REF_BUCKET)
        .createSignedUrl(storagePath, 120);

      return jsonResponse(
        {
          ok: true,
          reference: {
            ...insertedRef,
            download_url: signedData?.signedUrl ?? null,
            expires_in_seconds: signedData?.signedUrl ? 120 : null,
          },
        },
        201
      );
    }

    // -------------------------------------------------------------------------
    // GET /functions/v1/corpus-upload -> Pre-generation Coverage & Readiness Plan
    // -------------------------------------------------------------------------
    if (req.method === 'GET' && action) {
      return jsonResponse({ error: `Unknown GET action: ${action}`, code: 'unknown_action' }, 400);
    }

    if (req.method === 'GET') {
      const doReconcile = url.searchParams.get('reconcile') === '1' && caller.isAdmin;
      const reconcileCursor = url.searchParams.get('cursor')?.trim() || null;
      if (doReconcile && reconcileCursor && !decodeReconcileCursor(reconcileCursor)) {
        return jsonResponse({ error: 'Invalid cursor parameter.' }, 400);
      }
      const reconcileBatchSize = url.searchParams.get('batch_size');
      const reconcileOffsetRaw = url.searchParams.get('offset');
      const reconcileOffset = reconcileOffsetRaw ? Number(reconcileOffsetRaw) : 0;

      let reconcileSummary: ReconcileSummary | null = null;
      if (doReconcile) {
        reconcileSummary = await runSliceReconcile(supabaseAdmin, {
          limit: clampReconcileLimit(reconcileBatchSize),
          cursor: reconcileCursor,
          offset: Number.isInteger(reconcileOffset) && reconcileOffset >= 0 ? reconcileOffset : 0,
        });
      } else if (caller.isAdmin) {
        await auditStorageAndIndexReadOnly(supabaseAdmin);
      } else {
        // Prevent unprivileged contributor GET polling from forcing full-bucket/table scans
        const { data: recMeta } = await supabaseAdmin
          .from('corpus_reconciliation_state')
          .select('last_reconciled_at')
          .eq('id', 'primary')
          .maybeSingle();
        const lastMs = recMeta?.last_reconciled_at ? Date.parse(recMeta.last_reconciled_at) : NaN;
        if (!Number.isFinite(lastMs) || Date.now() - lastMs > 5 * 60_000) {
          await auditStorageAndIndexReadOnly(supabaseAdmin);
        }
      }

      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || '12') || 12, 1), 200);
      const afterFamily = url.searchParams.get('after_family') || '';
      const afterDomain = url.searchParams.get('after_domain') || '';
      const { coverage, stateRow } = await loadCoverageContext(supabaseAdmin, {
        limit,
        afterFamily,
        afterDomain,
      });

      const ready = stateRow.index_status === 'ready';
      if (!ready) {
        coverage.suggested_gaps = [];
        return jsonResponse(
          {
            code: 'index_incomplete',
            index_status: stateRow.index_status,
            last_reconciled_at: stateRow.last_reconciled_at,
            publication_withheld: true,
            missing_archives: stateRow.missing_archives ?? [],
            unindexed_archives: stateRow.unindexed_archives ?? [],
            removed_archives: stateRow.removed_archives ?? [],
            audit_summary: stateRow.audit_summary ?? {},
            ...(reconcileSummary ? { reconcile_batch: reconcileSummary } : {}),
            coverage,
            training_authorized: false,
            next_action:
              'Index scan is partial or stale. Publication is withheld until missing or removed archives are reconciled.',
          },
          503
        );
      }

      const targetPopulation = coverage.suggested_gaps[0] ?? null;
      return jsonResponse({
        code: 'generation_plan',
        index_status: stateRow.index_status,
        last_reconciled_at: stateRow.last_reconciled_at,
        publication_withheld: false,
        audit_summary: stateRow.audit_summary ?? {},
        ...(reconcileSummary ? { reconcile_batch: reconcileSummary } : {}),
        target_population: targetPopulation,
        coverage,
        training_authorized: false,
        next_action:
          coverage.suggested_gaps.length > 0
            ? 'Choose an under-target group for the next new primary case, then POST the ZIP to this same URL.'
            : 'Configured targets are met. Design a workflow with a distinct decision, source of authority, evidence conflict, or verification method.',
        variation_guidance: GENERATION_TIP,
      });
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=cli_keys_create -> Create key + encrypted owner secret
    // -------------------------------------------------------------------------
    if (req.method === 'POST' && action === 'cli_keys_create') {
      if (!caller.isAdmin || caller.authMethod !== 'jwt') {
        return jsonResponse(
          { error: 'Forbidden: CLI key creation requires an authenticated admin user session.' },
          403
        );
      }
      let bodyParams: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            bodyParams = parsed as Record<string, unknown>;
          }
        }
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }
      const secretSeed = Deno.env.get('CLI_KEY_ENCRYPTION_SECRET') || serviceRoleKey;
      const res = await createAdminCliKey(createSupabaseCliKeysAdapter(supabaseAdmin), {
        callerUserId: caller.userId,
        isAdmin: caller.isAdmin,
        name: bodyParams.name,
        secretSeed,
      });
      return jsonResponse(res.body, res.httpStatus);
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=cli_keys_copy|cli_keys_revoke|cli_keys_delete
    // Strict owner-only CLI key lifecycle actions (requester must be admin + creator)
    // -------------------------------------------------------------------------
    if (
      action === 'cli_keys_copy' ||
      action === 'cli_keys_revoke' ||
      action === 'cli_keys_delete'
    ) {
      if (action !== 'cli_keys_delete' && req.method !== 'POST') {
        return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
      }
      if (!caller.isAdmin || caller.authMethod !== 'jwt') {
        return jsonResponse(
          { error: 'Forbidden: CLI key management requires an authenticated admin user session.' },
          403
        );
      }
      let bodyParams: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            bodyParams = parsed as Record<string, unknown>;
          }
        }
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }
      const keyId = bodyParams.keyId ?? bodyParams.key_id ?? url.searchParams.get('key_id');
      const cliAdapter = createSupabaseCliKeysAdapter(supabaseAdmin);

      if (action === 'cli_keys_copy') {
        const secretSeed = Deno.env.get('CLI_KEY_ENCRYPTION_SECRET') || serviceRoleKey;
        const res = await copyOwnedCliKey(cliAdapter, {
          callerUserId: caller.userId,
          isAdmin: caller.isAdmin,
          keyId,
          secretSeed,
        });
        return jsonResponse(res.body, res.httpStatus);
      }

      if (action === 'cli_keys_revoke') {
        const res = await revokeOwnedCliKey(cliAdapter, {
          callerUserId: caller.userId,
          isAdmin: caller.isAdmin,
          keyId,
        });
        return jsonResponse(res.body, res.httpStatus);
      }

      const res = await deleteOwnedCliKey(cliAdapter, {
        callerUserId: caller.userId,
        isAdmin: caller.isAdmin,
        keyId,
      });
      return jsonResponse(res.body, res.httpStatus);
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=trash|restore -> Move to Trash or Restore (Admin only)
    // -------------------------------------------------------------------------
    if (action === 'trash' || action === 'restore') {
      if (req.method !== 'POST') {
        return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
      }
      if (!caller.isAdmin) {
        return jsonResponse(
          {
            error:
              action === 'trash'
                ? 'Forbidden: admin access is required to move corpus archives to Trash.'
                : 'Forbidden: admin access is required to restore corpus archives from Trash.',
          },
          403
        );
      }
      let bodyParams: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            bodyParams = parsed as Record<string, unknown>;
          }
        }
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }

      const uploadIds = bodyParams.uploadIds ?? bodyParams.upload_ids;
      const isTrashing = action === 'trash';

      // When trashing, first vacate canonical `corpus_XXXXXX.zip` keys by parking
      // objects at `<uploaded_by>/.trashed_<batch_id>.zip` so compaction can reuse slots cleanly.
      if (isTrashing) {
        const parsedIds = normalizeDeleteUploadIds(uploadIds);
        if (!parsedIds.error && parsedIds.ids.length > 0) {
          const { data: parkTargets } = await supabaseAdmin
            .from('corpus_uploads')
            .select('id, batch_id, uploaded_by, corpus_seq, original_filename, storage_path, status, is_trashed')
            .in('id', parsedIds.ids)
            .eq('is_trashed', false);
          if (Array.isArray(parkTargets) && parkTargets.length > 0) {
            await parkTrashedStorageObjects(
              createSupabaseSerialStorageAdapter(supabaseAdmin),
              parkTargets as SerialStorageTargetRow[]
            );
          }
        }
      }

      const result = await runBatchTrashUploads(createSupabaseTrashAdapter(supabaseAdmin), {
        uploadIds,
        callerUserId: caller.userId,
        isAdmin: caller.isAdmin,
        isTrashed: isTrashing,
      });

      if (
        result.httpStatus === 200 &&
        'updatedCount' in result.body &&
        result.body.updatedCount > 0
      ) {
        try {
          // One small sequential pass keeps the request well inside the edge function's
          // wall-clock limit; later trash/delete calls or the admin alignment action
          // finish any remaining rows.
          const storageAlignment = await runBoundedStorageAlignment(supabaseAdmin, {
            limit: POST_MUTATION_ALIGNMENT_LIMIT,
            dryRun: false,
            includeTrashed: false,
          });
          return jsonResponse({ ...result.body, storageAlignment }, result.httpStatus);
        } catch (alignErr) {
          console.warn('[corpus-upload] Post-trash storage alignment deferred:', alignErr);
        }
      }

      return jsonResponse(result.body, result.httpStatus);
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=training_status|send_to_training|mark_completed|return_to_active
    // -------------------------------------------------------------------------
    if (
      action === 'training_status' ||
      action === 'send_to_training' ||
      action === 'mark_completed' ||
      action === 'return_to_active'
    ) {
      if (req.method !== 'POST') {
        return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
      }
      if (!caller.isAdmin) {
        return jsonResponse(
          { error: 'Forbidden: admin access is required to manage the Training queue.' },
          403
        );
      }
      let bodyParams: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            bodyParams = parsed as Record<string, unknown>;
          }
        }
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }

      const defaultStatus =
        action === 'send_to_training'
          ? 'in_training'
          : action === 'mark_completed'
            ? 'completed'
            : action === 'return_to_active'
              ? 'none'
              : undefined;
      const uploadIds = bodyParams.uploadIds ?? bodyParams.upload_ids;
      const trainingStatus =
        bodyParams.trainingStatus ?? bodyParams.training_status ?? defaultStatus;

      const result = await runBatchTrainingStatusUpdate(
        createSupabaseTrainingStatusAdapter(supabaseAdmin),
        {
          uploadIds,
          callerUserId: caller.userId,
          isAdmin: caller.isAdmin,
          trainingStatus,
        }
      );
      return jsonResponse(result.body, result.httpStatus);
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=quality_status|send_to_quality_check|mark_quality_passed|mark_needs_fix|move_to_active
    // -------------------------------------------------------------------------
    if (
      action === 'quality_status' ||
      action === 'send_to_quality_check' ||
      action === 'mark_quality_passed' ||
      action === 'mark_needs_fix' ||
      action === 'move_to_active'
    ) {
      if (req.method !== 'POST') {
        return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
      }
      if (!caller.isAdmin) {
        return jsonResponse(
          { error: 'Forbidden: admin access is required to manage Quality Check.' },
          403
        );
      }
      let bodyParams: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            bodyParams = parsed as Record<string, unknown>;
          }
        }
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }

      const uploadIds = bodyParams.uploadIds ?? bodyParams.upload_ids;
      const moveToActive =
        typeof bodyParams.moveToActive === 'boolean'
          ? bodyParams.moveToActive
          : typeof bodyParams.move_to_active === 'boolean'
            ? bodyParams.move_to_active
            : undefined;

      const defaultInQualityQueue =
        action === 'send_to_quality_check'
          ? true
          : action === 'move_to_active'
            ? false
            : moveToActive !== undefined
              ? !moveToActive
              : undefined;

      const defaultQualityStatus =
        action === 'send_to_quality_check'
          ? 'in_quality_check'
          : action === 'mark_quality_passed'
            ? 'quality_passed'
            : action === 'mark_needs_fix'
              ? 'needs_fix'
              : undefined;

      const rawInQualityQueue =
        bodyParams.inQualityQueue ?? bodyParams.in_quality_queue ?? defaultInQualityQueue;
      const rawQualityStatus =
        bodyParams.qualityStatus ?? bodyParams.quality_status ?? defaultQualityStatus;
      const hasNotesField =
        Object.prototype.hasOwnProperty.call(bodyParams, 'qualityNotes') ||
        Object.prototype.hasOwnProperty.call(bodyParams, 'quality_notes') ||
        Object.prototype.hasOwnProperty.call(bodyParams, 'notes');
      const rawNotes =
        bodyParams.qualityNotes ?? bodyParams.quality_notes ?? bodyParams.notes ?? null;

      const result = await runBatchQualityStatusUpdate(
        createSupabaseQualityStatusAdapter(supabaseAdmin),
        {
          uploadIds,
          callerUserId: caller.userId,
          isAdmin: caller.isAdmin,
          inQualityQueue: rawInQualityQueue,
          qualityStatus: rawQualityStatus,
          qualityNotes: rawNotes,
          updateNotes: hasNotesField,
        }
      );
      return jsonResponse(result.body, result.httpStatus);
    }

    // -------------------------------------------------------------------------
    // POST|DELETE /functions/v1/corpus-upload?action=delete -> Batch Storage + DB Delete (Admin only)
    // -------------------------------------------------------------------------
    if (action === 'delete') {
      if (!caller.isAdmin) {
        return jsonResponse(
          { error: 'Forbidden: admin access is required to delete corpus archives.' },
          403
        );
      }
      let bodyParams: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            bodyParams = parsed as Record<string, unknown>;
          }
        }
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }

      const uploadIds = bodyParams.uploadIds ?? bodyParams.upload_ids;
      const result = await runBatchDeleteUploads(createSupabaseDeleteAdapter(supabaseAdmin), {
        uploadIds,
        callerUserId: caller.userId,
        isAdmin: caller.isAdmin,
      });

      if (
        result.httpStatus === 200 &&
        'dbDeletedCount' in result.body &&
        result.body.dbDeletedCount > 0
      ) {
        try {
          // One small sequential pass keeps the request well inside the edge function's
          // wall-clock limit; later trash/delete calls or the admin alignment action
          // finish any remaining rows.
          const storageAlignment = await runBoundedStorageAlignment(supabaseAdmin, {
            limit: POST_MUTATION_ALIGNMENT_LIMIT,
            dryRun: false,
            includeTrashed: false,
          });
          return jsonResponse({ ...result.body, storageAlignment }, result.httpStatus);
        } catch (alignErr) {
          console.warn('[corpus-upload] Post-delete storage alignment deferred:', alignErr);
        }
      }

      return jsonResponse(result.body, result.httpStatus);
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=reconcile -> Bounded Admin Reconcile
    // -------------------------------------------------------------------------
    if (action === 'reconcile') {
      if (!caller.isAdmin) {
        return jsonResponse({ error: 'Forbidden: reconciliation requires admin role.' }, 403);
      }

      let bodyParams: Record<string, unknown> = {};
      const reqContentType = (req.headers.get('Content-Type') || '').toLowerCase();
      if (reqContentType.includes('application/json')) {
        try {
          const text = (await req.text()).trim();
          if (text) {
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              bodyParams = parsed as Record<string, unknown>;
            }
          }
        } catch {
          return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
        }
      }

      const rawLimit =
        url.searchParams.get('limit') ??
        url.searchParams.get('batch_size') ??
        bodyParams.limit ??
        bodyParams.batch_size;
      const rawCursor =
        url.searchParams.get('cursor')?.trim() ??
        (typeof bodyParams.cursor === 'string' ? bodyParams.cursor.trim() : '') ??
        '';
      const cursor = rawCursor || null;
      if (cursor && !decodeReconcileCursor(cursor)) {
        return jsonResponse({ error: 'Invalid cursor parameter.' }, 400);
      }

      const rawOffset = url.searchParams.get('offset') ?? bodyParams.offset;
      let offset = 0;
      if (rawOffset !== null && rawOffset !== undefined && String(rawOffset).trim() !== '') {
        const parsedOffset = Number(rawOffset);
        if (!Number.isInteger(parsedOffset) || parsedOffset < 0) {
          return jsonResponse({ error: 'Invalid offset parameter. Must be a non-negative integer.' }, 400);
        }
        offset = parsedOffset;
      }

      const rawBudget = url.searchParams.get('budget_ms') ?? bodyParams.budget_ms;
      const rawPerItemBudget = url.searchParams.get('per_item_budget_ms') ?? bodyParams.per_item_budget_ms;
      const rawMaxItemBytes = url.searchParams.get('max_item_bytes') ?? bodyParams.max_item_bytes;
      const rawSeqMin = url.searchParams.get('seq_min') ?? bodyParams.seq_min;
      const rawSeqMax = url.searchParams.get('seq_max') ?? bodyParams.seq_max;
      const limit = clampReconcileLimit(rawLimit);
      const budgetMs = clampReconcileBudgetMs(rawBudget);
      const perItemBudgetMs = clampPerItemBudgetMs(rawPerItemBudget);
      const maxItemBytes =
        rawMaxItemBytes !== null && rawMaxItemBytes !== undefined && Number(rawMaxItemBytes) > 0
          ? Number(rawMaxItemBytes)
          : undefined;
      const seqMin =
        rawSeqMin !== null && rawSeqMin !== undefined && Number(rawSeqMin) >= 1
          ? Math.trunc(Number(rawSeqMin))
          : undefined;
      const seqMax =
        rawSeqMax !== null && rawSeqMax !== undefined && Number(rawSeqMax) >= 1
          ? Math.trunc(Number(rawSeqMax))
          : undefined;

      const summary = await runSliceReconcile(supabaseAdmin, {
        limit,
        cursor,
        offset,
        budgetMs,
        perItemBudgetMs,
        maxItemBytes,
        seqMin,
        seqMax,
      });

      if (!summary.has_more && summary.remaining_unindexed === 0 && !seqMin && !seqMax) {
        await auditStorageAndIndexReadOnly(supabaseAdmin).catch(() => null);
      }

      const includeCoverage =
        (url.searchParams.get('include_coverage') === '1' || bodyParams.include_coverage === true) &&
        summary.elapsed_ms < 5_000;
      const coveragePayload = includeCoverage
        ? { coverage: (await loadCoverageContext(supabaseAdmin)).coverage }
        : {};

      return jsonResponse({
        code: 'reconciled',
        ...(summary || {}),
        ...coveragePayload,
      });
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=finalize_serial_storage -> Rename
    // a newly uploaded staging object to `<uploaded_by>/corpus_XXXXXX.zip`
    // -------------------------------------------------------------------------
    if (action === 'finalize_serial_storage') {
      if (req.method !== 'POST') {
        return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
      }
      let bodyParams: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            bodyParams = parsed as Record<string, unknown>;
          }
        }
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }

      const uploadId = String(bodyParams.upload_id ?? bodyParams.uploadId ?? '').trim();
      const batchId = String(bodyParams.batch_id ?? bodyParams.batchId ?? '').trim();
      const providedSha = String(bodyParams.sha256 ?? '').trim().toLowerCase();
      const providedContentSha = String(bodyParams.content_sha256 ?? bodyParams.contentSha256 ?? '').trim().toLowerCase();
      const autoDrain = bodyParams.auto_drain === true;
      if (!uploadId && !batchId) {
        return jsonResponse({ error: 'Provide upload_id or batch_id.' }, 400);
      }

      let targetQuery = supabaseAdmin
        .from('corpus_uploads')
        .select('id, uploaded_by, corpus_seq, storage_path, status, sha256, content_sha256, file_size_bytes')
        .limit(1);
      if (uploadId) {
        if (!UUID_REGEX.test(uploadId)) {
          return jsonResponse({ error: 'Invalid upload_id UUID.' }, 400);
        }
        targetQuery = targetQuery.eq('id', uploadId);
      } else {
        if (!UUID_REGEX.test(batchId)) {
          return jsonResponse({ error: 'Invalid batch_id UUID.' }, 400);
        }
        targetQuery = targetQuery.eq('batch_id', batchId);
      }

      const { data: targetRow, error: targetErr } = await targetQuery.maybeSingle();
      if (targetErr) {
        return jsonResponse({ error: targetErr.message }, 500);
      }
      if (!targetRow) {
        return jsonResponse({ error: 'Corpus upload record not found.' }, 404);
      }
      if (!caller.isAdmin && String(targetRow.uploaded_by || '').toLowerCase() !== caller.userId.toLowerCase()) {
        return jsonResponse({ error: 'Forbidden: you can only finalize your own upload.' }, 403);
      }

      if (!targetRow.sha256 && /^[a-f0-9]{64}$/.test(providedSha)) {
        await supabaseAdmin
          .from('corpus_uploads')
          .update({ sha256: providedSha })
          .eq('id', targetRow.id)
          .is('sha256', null);
      }

      if (!targetRow.content_sha256 && /^[a-f0-9]{64}$/.test(providedContentSha)) {
        await supabaseAdmin
          .from('corpus_uploads')
          .update({ content_sha256: providedContentSha })
          .eq('id', targetRow.id)
          .is('content_sha256', null);
      }

      const adapter = createSupabaseSerialStorageAdapter(supabaseAdmin);
      let result = await finalizeSerialStorageObject(adapter, String(targetRow.id));

      // Collision self-heal: if target canonical slot was occupied or drift remains, heal bounded batch automatically
      if (!result.ok || autoDrain) {
        if (caller.isAdmin) {
          const healSummary = await runBoundedStorageAlignment(supabaseAdmin, {
            limit: result.ok ? 10 : 25,
            dryRun: false,
            includeTrashed: false,
          }).catch(() => null);
          if (!result.ok) {
            result = await finalizeSerialStorageObject(adapter, String(targetRow.id));
          } else if (healSummary) {
            result.auto_aligned = healSummary.renamed;
          }
        } else {
          const { data: ownRows } = await supabaseAdmin
            .from('corpus_uploads')
            .select('id, batch_id, uploaded_by, corpus_seq, original_filename, storage_path, status, is_trashed')
            .eq('uploaded_by', caller.userId)
            .eq('is_trashed', false)
            .neq('status', 'failed')
            .not('corpus_seq', 'is', null)
            .order('corpus_seq', { ascending: false })
            .limit(25);
          const ownDrifted = ((ownRows ?? []) as SerialStorageTargetRow[]).filter((row) => {
            const expected = buildCanonicalSerialStoragePath(row.uploaded_by, row.corpus_seq);
            return Boolean(expected && row.storage_path !== expected);
          });
          if (ownDrifted.length > 0) {
            await realignNonCanonicalStorageBatch(adapter, ownDrifted.slice(0, 10), {
              dryRun: false,
              concurrency: 4,
            }).catch(() => null);
            if (!result.ok) {
              result = await finalizeSerialStorageObject(adapter, String(targetRow.id));
            }
          }
        }
      }

      // Auto-populate missing SHA-256 & index newly finalized V21 upload (<= 4 MiB guard)
      const finalPath = result.storage_path || String(targetRow.storage_path || '');
      const shouldComputeSha =
        result.ok &&
        (!targetRow.sha256 || !targetRow.content_sha256) &&
        (!/^[a-f0-9]{64}$/.test(providedSha) || !/^[a-f0-9]{64}$/.test(providedContentSha)) &&
        finalPath &&
        Number(targetRow.file_size_bytes || 0) <= 10 * 1024 * 1024;
      const shouldBaselineIndex =
        result.ok &&
        bodyParams.reconcile !== false &&
        finalPath &&
        Number(targetRow.file_size_bytes || 0) > 0 &&
        Number(targetRow.file_size_bytes || 0) <= 6 * 1024 * 1024;

      if (shouldComputeSha || shouldBaselineIndex) {
        try {
          const { data: fullMeta } = await supabaseAdmin
            .from('corpus_uploads')
            .select('id, batch_id, uploaded_by, original_filename, dataset_name, model_version, corpus_seq, sha256, content_sha256')
            .eq('id', targetRow.id)
            .maybeSingle();

          const { data: blob } = await archiveStorage(supabaseAdmin).download(finalPath);
          if (blob) {
            const rawBytes = new Uint8Array(await blob.arrayBuffer());
            if (!targetRow.sha256 && !/^[a-f0-9]{64}$/.test(providedSha)) {
              const digest = await sha256Hex(rawBytes);
              await supabaseAdmin
                .from('corpus_uploads')
                .update({ sha256: digest })
                .eq('id', targetRow.id)
                .is('sha256', null);
            }
            if (!targetRow.content_sha256 && !/^[a-f0-9]{64}$/.test(providedContentSha)) {
              const contentDigest = await computeZipContentSha256(rawBytes, 10 * 1024 * 1024);
              if (contentDigest) {
                await supabaseAdmin
                  .from('corpus_uploads')
                  .update({ content_sha256: contentDigest })
                  .eq('id', targetRow.id)
                  .is('content_sha256', null);
              }
            }
            if (shouldBaselineIndex && fullMeta) {
              try {
                const isR12 = await isR12ArchiveBytes(rawBytes, 6 * 1024 * 1024);
                const screened = isR12
                  ? await screenR12Archive(rawBytes, 6 * 1024 * 1024)
                  : await screenV21Archive(rawBytes, 6 * 1024 * 1024, {
                      buildRepairedZip: false,
                    });
                await supabaseAdmin.rpc('commit_screened_corpus_batch', {
                  p_payload: {
                    batch_id: screened.batch_id,
                    upload_batch_uuid: fullMeta.batch_id,
                    published_corpus_seq: fullMeta.corpus_seq,
                    source_sha256: screened.source_sha256,
                    candidate_sha256: screened.candidate_sha256,
                    projection_hash: screened.projection_hash,
                    mode: 'baseline',
                    uploaded_by: fullMeta.uploaded_by,
                    original_filename: fullMeta.original_filename,
                    dataset_name: fullMeta.dataset_name,
                    model_version: fullMeta.model_version,
                    storage_path: finalPath,
                    original_storage_path: finalPath,
                    candidate_storage_path: finalPath,
                    file_size_bytes: rawBytes.length,
                    ...(isR12 ? { format_version: R12_FORMAT_VERSION, r12_summary: (screened as { summary?: unknown }).summary } : {}),
                    case_count: screened.case_count,
                    role_row_count: screened.role_row_count,
                    events: screened.events,
                    cases: screened.cases,
                    role_pairs: screened.role_pairs,
                  },
                });
                result.indexed = true;
              } catch {
                // Non-V21 or complex archives wait for bounded reconcile
              }
            }
          }
        } catch {
          // Non-fatal: backfill endpoint can fill missed hashes/index later
        }
      }

      if (!result.ok) {
        return jsonResponse(result, 500);
      }
      return jsonResponse(result, 200);
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=finalize_serial_storage_batch ->
    // High-throughput parallel rename of up to 100 uploaded staging objects
    // -------------------------------------------------------------------------
    if (action === 'finalize_serial_storage_batch') {
      if (req.method !== 'POST') {
        return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
      }
      let bodyParams: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            bodyParams = parsed as Record<string, unknown>;
          }
        }
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }

      const rawItems = Array.isArray(bodyParams.items)
        ? (bodyParams.items as Record<string, unknown>[])
        : Array.isArray(bodyParams.upload_ids)
          ? (bodyParams.upload_ids as unknown[]).map((id) => ({ upload_id: id }))
          : [];

      const uploadIds = Array.from(
        new Set(
          rawItems
            .map((it) => String((it as Record<string, unknown>)?.upload_id ?? (it as Record<string, unknown>)?.uploadId ?? '').trim())
            .filter((id) => UUID_REGEX.test(id))
        )
      ).slice(0, 100);

      if (uploadIds.length === 0) {
        return jsonResponse({ error: 'Provide at least one valid upload_id.' }, 400);
      }

      const { data: rows, error: fetchErr } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id, batch_id, uploaded_by, corpus_seq, original_filename, storage_path, status, is_trashed, file_size_bytes')
        .in('id', uploadIds);

      if (fetchErr) {
        return jsonResponse({ error: fetchErr.message }, 500);
      }

      const eligibleRows = ((rows ?? []) as SerialStorageTargetRow[]).filter(
        (r) =>
          (caller.isAdmin || String(r.uploaded_by || '').toLowerCase() === caller.userId.toLowerCase()) &&
          r.status !== 'failed' &&
          !r.is_trashed &&
          typeof r.corpus_seq === 'number' &&
          r.corpus_seq > 0
      );

      const moveSuccesses: { upload_id: string; new_path: string; expected_old_path: string; corpus_seq: number | null }[] = [];
      const alreadyCanonicalResults: { upload_id: string; ok: boolean; storage_path: string; corpus_seq: number | null }[] = [];
      const fallbackIds: string[] = [];

      const MOVE_CONCURRENCY = Math.min(10, Math.max(eligibleRows.length, 1));
      let cursor = 0;
      await Promise.all(
        Array.from({ length: MOVE_CONCURRENCY }, async () => {
          while (cursor < eligibleRows.length) {
            const row = eligibleRows[cursor++];
            if (!row) continue;
            const canonicalPath = buildCanonicalSerialStoragePath(row.uploaded_by, row.corpus_seq);
            if (!canonicalPath) continue;
            if (row.storage_path === canonicalPath) {
              alreadyCanonicalResults.push({
                upload_id: row.id,
                ok: true,
                storage_path: canonicalPath,
                corpus_seq: row.corpus_seq,
              });
              continue;
            }
            const { error: moveErr } = await supabaseAdmin.storage
              .from('corpus-archives')
              .move(row.storage_path, canonicalPath);
            if (!moveErr) {
              moveSuccesses.push({
                upload_id: row.id,
                new_path: canonicalPath,
                expected_old_path: row.storage_path,
                corpus_seq: row.corpus_seq,
              });
            } else {
              fallbackIds.push(row.id);
            }
          }
        })
      );

      const results: { upload_id: string; ok: boolean; storage_path?: string; corpus_seq?: number | null; error?: string }[] = [
        ...alreadyCanonicalResults,
      ];

      if (moveSuccesses.length > 0) {
        const { error: batchDbErr } = await supabaseAdmin.rpc('update_corpus_serial_storage_paths_batch', {
          p_updates: moveSuccesses.map((m) => ({
            upload_id: m.upload_id,
            new_path: m.new_path,
            expected_old_path: m.expected_old_path,
          })),
        });
        if (batchDbErr) {
          // Roll back storage moves cleanly if batch DB update fails
          await Promise.all(
            moveSuccesses.map((m) =>
              supabaseAdmin.storage.from('corpus-archives').move(m.new_path, m.expected_old_path).catch(() => {})
            )
          );
          for (const m of moveSuccesses) {
            results.push({ upload_id: m.upload_id, ok: false, error: batchDbErr.message });
          }
        } else {
          // The batch RPC silently skips rows that fail its checks (it only returns a count),
          // so confirm each row now points at its new path before reporting success.
          const { data: afterRows, error: afterErr } = await supabaseAdmin
            .from('corpus_uploads')
            .select('id, storage_path')
            .in('id', moveSuccesses.map((m) => m.upload_id));
          const pathAfter = new Map<string, string | null>(
            ((afterRows ?? []) as { id: string; storage_path: string | null }[]).map((r) => [r.id, r.storage_path])
          );
          for (const m of moveSuccesses) {
            const persisted = !afterErr && pathAfter.get(m.upload_id) === m.new_path;
            if (persisted) {
              results.push({
                upload_id: m.upload_id,
                ok: true,
                storage_path: m.new_path,
                corpus_seq: m.corpus_seq,
              });
              continue;
            }
            if (!afterErr && pathAfter.get(m.upload_id) === m.expected_old_path) {
              // DB still references the old path: put the object back where the row expects it.
              await supabaseAdmin.storage
                .from('corpus-archives')
                .move(m.new_path, m.expected_old_path)
                .catch(() => {});
            }
            results.push({
              upload_id: m.upload_id,
              ok: false,
              error: afterErr
                ? `Could not confirm storage_path update: ${afterErr.message}`
                : 'Database did not accept the canonical storage_path; storage move reverted.',
            });
          }
        }
      }

      if (fallbackIds.length > 0) {
        const adapter = createSupabaseSerialStorageAdapter(supabaseAdmin);
        const fallbackRows = eligibleRows.filter((r) => fallbackIds.includes(r.id));
        const alignRes = await realignNonCanonicalStorageBatch(adapter, fallbackRows, {
          dryRun: false,
          concurrency: 4,
        });
        for (const r of alignRes.results) {
          if (r) {
            results.push({
              upload_id: r.id,
              ok: r.ok,
              storage_path: r.storage_path,
              corpus_seq: r.corpus_seq,
              error: r.error,
            });
          }
        }
      }

      return jsonResponse(
        {
          ok: results.every((r) => r.ok),
          finalized_count: results.filter((r) => r.ok).length,
          results,
        },
        200
      );
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=backfill_serial_storage|align_serial_storage -> Admin
    // fill missing serials (never renumbers) + bounded batch rename into canonical serial filenames
    // -------------------------------------------------------------------------
    if (action === 'backfill_serial_storage' || action === 'align_serial_storage') {
      if (req.method !== 'POST') {
        return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
      }
      if (!caller.isAdmin) {
        return jsonResponse({ error: `Forbidden: ${action} requires admin role.` }, 403);
      }

      let bodyParams: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            bodyParams = parsed as Record<string, unknown>;
          }
        }
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }

      const rawLimit = Number(url.searchParams.get('limit') ?? bodyParams.limit ?? 150);
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 500) : 150;
      const dryRun =
        url.searchParams.get('dry_run') === '1' ||
        bodyParams.dry_run === true ||
        bodyParams.dryRun === true;
      const includeTrashed = bodyParams.include_trashed === true;

      if (!dryRun) {
        // Only gives numbers to active rows that have none; existing serials are permanent.
        const { error: compactErr } = await supabaseAdmin.rpc('compact_corpus_upload_sequences');
        if (compactErr) {
          return jsonResponse({ error: compactErr.message || 'Serial fill failed' }, 500);
        }
      }

      const summary = await runBoundedStorageAlignment(supabaseAdmin, {
        limit,
        dryRun,
        includeTrashed,
      });
      return jsonResponse(summary);
    }

    if (action === 'repair_storage_swaps') {
      if (req.method !== 'POST') {
        return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
      }
      if (!caller.isAdmin) {
        return jsonResponse({ error: 'Forbidden: storage swap repair requires admin role.' }, 403);
      }
      let bodyParams: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) bodyParams = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }
      const minSeq = Math.max(1, Math.trunc(Number(url.searchParams.get('min_seq') ?? bodyParams.min_seq ?? 1)));
      const maxSeq = Math.max(minSeq, Math.trunc(Number(url.searchParams.get('max_seq') ?? bodyParams.max_seq ?? 999999)));
      const dryRun = url.searchParams.get('dry_run') === '1' || bodyParams.dry_run === true;
      const report = await repairSwappedAndAuditMissingStorage(supabaseAdmin, { minSeq, maxSeq, dryRun });
      return jsonResponse(report);
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=cleanup_orphaned_storage -> Admin
    // safe pruning of unreferenced, aged leftover objects in corpus-archives
    // -------------------------------------------------------------------------
    // POST ?action=r2_health -> admin self-test of the Cloudflare R2 secrets and bucket
    if (action === 'r2_health') {
      if (req.method !== 'POST') {
        return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
      }
      if (!caller.isAdmin) {
        return jsonResponse({ error: 'Forbidden: R2 health check requires admin role.' }, 403);
      }
      return jsonResponse(await r2HealthCheck('https://craftly-corpus-generator.vercel.app'), 200);
    }

    // POST ?action=offload_archives_to_r2 -> admin run of the R2 move job (dry_run defaults to true)
    if (action === 'offload_archives_to_r2') {
      if (req.method !== 'POST') {
        return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
      }
      if (!caller.isAdmin) {
        return jsonResponse({ error: 'Forbidden: moving archives to R2 requires admin role.' }, 403);
      }
      let body: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) body = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }
      return jsonResponse(await handleOffloadArchivesToR2(supabaseAdmin, body, false), 200);
    }

    // POST ?action=archive_links -> signed download links (own folder, or any for admins)
    if (action === 'archive_links') {
      if (req.method !== 'POST') {
        return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
      }
      let body: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) body = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }
      const links = await handleArchiveLinks(supabaseAdmin, caller, body);
      return jsonResponse(links.body, links.status);
    }

    // POST ?action=recover_staged_uploads -> admin run (dry_run defaults to true)
    if (action === 'recover_staged_uploads') {
      if (req.method !== 'POST') {
        return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
      }
      if (!caller.isAdmin) {
        return jsonResponse({ error: 'Forbidden: staged upload recovery requires admin role.' }, 403);
      }
      let body: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) body = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }
      return jsonResponse(await handleRecoverStagedUploads(supabaseAdmin, finalizeForRecovery(supabaseAdmin), body, false), 200);
    }

    // POST ?action=discard_staged_uploads -> admin removes needs_attention staged objects (dry_run defaults to true)
    if (action === 'discard_staged_uploads') {
      if (req.method !== 'POST') {
        return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
      }
      if (!caller.isAdmin) {
        return jsonResponse({ error: 'Forbidden: discarding staged uploads requires admin role.' }, 403);
      }
      let body: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) body = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }
      return jsonResponse(await handleDiscardStagedUploads(supabaseAdmin, body), 200);
    }

    if (action === 'cleanup_orphaned_storage') {
      if (req.method !== 'POST') {
        return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
      }
      if (!caller.isAdmin) {
        return jsonResponse({ error: 'Forbidden: orphan cleanup requires admin role.' }, 403);
      }

      let bodyParams: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            bodyParams = parsed as Record<string, unknown>;
          }
        }
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }

      const rawLimit = Number(url.searchParams.get('limit') ?? bodyParams.limit ?? 100);
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 100;
      const rawMinAge = Number(bodyParams.min_age_minutes ?? url.searchParams.get('min_age_minutes') ?? 60);
      const minAgeMinutes = Number.isFinite(rawMinAge) ? Math.min(Math.max(Math.trunc(rawMinAge), 5), 525600) : 60;
      const dryRun =
        url.searchParams.get('dry_run') === '1' ||
        bodyParams.dry_run === true ||
        bodyParams.dryRun === true;

      const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc(
        'list_orphaned_corpus_storage_objects',
        {
          p_limit: limit,
          p_min_age_minutes: minAgeMinutes,
        }
      );
      if (rpcErr) {
        return jsonResponse({ error: rpcErr.message || 'Orphaned storage lookup failed' }, 500);
      }

      const parsed = (rpcData ?? {}) as {
        total_orphans?: number;
        objects?: { storage_path?: string; size_bytes?: number; created_at?: string }[];
      };
      const totalBefore = Number(parsed.total_orphans || 0);
      const candidates = Array.isArray(parsed.objects) ? parsed.objects : [];
      const candidatePaths = candidates
        .map((c) => String(c?.storage_path || '').trim())
        .filter((p) => Boolean(p) && !/(^|\/)\.\.(\/|$)/.test(p));

      if (dryRun || candidatePaths.length === 0) {
        return jsonResponse({
          ok: true,
          dry_run: dryRun,
          total_orphans_before: totalBefore,
          deleted: 0,
          remaining_orphans: totalBefore,
          done: totalBefore === 0,
          sample: candidates.slice(0, 25),
        });
      }

      // Secondary runtime guard: re-verify none of candidatePaths were referenced concurrently
      const { data: liveRefs, error: refErr } = await supabaseAdmin
        .from('corpus_uploads')
        .select('storage_path')
        .in('storage_path', candidatePaths);
      if (refErr) {
        return jsonResponse({ error: refErr.message || 'Failed re-verifying upload references' }, 500);
      }
      const referencedSet = new Set(
        ((liveRefs ?? []) as { storage_path?: string | null }[])
          .map((r) => String(r.storage_path || '').trim())
          .filter(Boolean)
      );
      const safeDeletePaths = candidatePaths.filter((p) => !referencedSet.has(p));

      let deletedCount = 0;
      if (safeDeletePaths.length > 0) {
        const { data: removedRows, error: rmErr } = await supabaseAdmin.storage
          .from('corpus-archives')
          .remove(safeDeletePaths);
        if (rmErr) {
          return jsonResponse({ error: rmErr.message || 'Storage remove failed' }, 500);
        }
        deletedCount = Array.isArray(removedRows) ? removedRows.length : safeDeletePaths.length;
      }

      const remaining = Math.max(totalBefore - deletedCount, 0);
      if (remaining === 0) {
        await auditStorageAndIndexReadOnly(supabaseAdmin).catch(() => null);
      }

      return jsonResponse({
        ok: true,
        dry_run: false,
        total_orphans_before: totalBefore,
        deleted: deletedCount,
        skipped_referenced: candidatePaths.length - safeDeletePaths.length,
        remaining_orphans: remaining,
        done: remaining === 0,
      });
    }

    if (req.method === 'POST' && (action === 'cli_prepare_signed_upload' || action === 'cli_commit_signed_upload')) {
      let bodyParams: Record<string, unknown> = {};
      try {
        bodyParams = JSON.parse(await req.text()) as Record<string, unknown>;
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }
      const signedAdapter: SignedCliUploadAdapter = {
        async isIndexReady() {
          await auditStorageAndIndexReadOnly(supabaseAdmin);
          const { stateRow } = await loadCoverageContext(supabaseAdmin);
          return stateRow.index_status === 'ready';
        },
        async findIndexedBatch(batchId, sourceSha) {
          const [{ data: byId }, { data: bySha }] = await Promise.all([
            supabaseAdmin.from('corpus_index_batches').select('batch_id, source_sha256, projection_hash, receipt, published_corpus_seq').eq('batch_id', batchId).eq('indexed_active', true).maybeSingle(),
            supabaseAdmin.from('corpus_index_batches').select('batch_id, source_sha256, projection_hash, receipt, published_corpus_seq').eq('source_sha256', sourceSha).eq('indexed_active', true).maybeSingle(),
          ]);
          return (byId ?? bySha ?? null) as ReturnType<SignedCliUploadAdapter['findIndexedBatch']> extends Promise<infer R> ? R : never;
        },
        async findDuplicateUpload({ batchId, sourceSha, contentSha, caseRawHashes }) {
          const { data: shaHit } = await supabaseAdmin.from('corpus_uploads').select('corpus_seq').eq('is_trashed', false).neq('status', 'failed').eq('sha256', sourceSha).limit(1).maybeSingle();
          if (shaHit) return `Duplicate file content (SHA-256) matching #${shaHit.corpus_seq}`;
          if (contentSha) {
            const { data: contHit } = await supabaseAdmin.from('corpus_uploads').select('corpus_seq').eq('is_trashed', false).neq('status', 'failed').eq('content_sha256', contentSha).limit(1).maybeSingle();
            if (contHit) return `Duplicate inner archive data matching #${contHit.corpus_seq}`;
          }
          if (batchId) {
            const { data: bHit } = await supabaseAdmin.from('corpus_uploads').select('corpus_seq').eq('is_trashed', false).neq('status', 'failed').eq('v21_batch_id', batchId).limit(1).maybeSingle();
            if (bHit) return `Duplicate batch ID matching #${bHit.corpus_seq}`;
          }
          if (caseRawHashes && caseRawHashes.length > 0) {
            // Btree lookup table (fast_intake_lookups); the GIN overlap index is gone.
            const { data: caseSeq } = await supabaseAdmin.rpc('find_active_case_hash_upload', { p_hashes: caseRawHashes });
            if (typeof caseSeq === 'number') return `Duplicate inner case payload matching #${caseSeq}`;
          }
          return null;
        },
        async createSignedUploadUrl(pendingPath) {
          const { data, error } = await supabaseAdmin.storage.from('corpus-archives').createSignedUploadUrl(pendingPath);
          if (error || !data?.signedUrl) throw new Error(error?.message || 'Failed creating signed upload URL');
          return { signedUrl: data.signedUrl, token: data.token };
        },
        async statPendingObject(pendingPath) {
          const idx = pendingPath.lastIndexOf('/');
          const folder = pendingPath.slice(0, idx);
          const name = pendingPath.slice(idx + 1);
          const { data, error } = await supabaseAdmin.storage.from('corpus-archives').list(folder, { search: name, limit: 10 });
          if (error || !Array.isArray(data)) return { exists: false, sizeBytes: null };
          const hit = data.find((entry: { name?: string }) => entry.name === name) as { metadata?: { size?: number } } | undefined;
          const sz = typeof hit?.metadata?.size === 'number' ? hit.metadata.size : Number(hit?.metadata?.size);
          return hit && Number.isFinite(sz) ? { exists: true, sizeBytes: sz } : { exists: false, sizeBytes: null };
        },
        async downloadPendingBytes(pendingPath) {
          const { data, error } = await supabaseAdmin.storage.from('corpus-archives').download(pendingPath);
          if (error || !data) throw new Error(error?.message || 'Failed downloading pending archive');
          return new Uint8Array(await data.arrayBuffer());
        },
        async moveObject(fromPath, toPath) {
          const { error } = await supabaseAdmin.storage.from('corpus-archives').move(fromPath, toPath);
          return error ? { ok: false, error: error.message } : { ok: true };
        },
        async removeObject(targetPath) {
          await supabaseAdmin.storage.from('corpus-archives').remove([targetPath]).catch(() => null);
        },
        sha256HexBytes: (data) => sha256Hex(data),
        screenR12Bytes: (rawBytes, limitBytes) => screenR12Archive(rawBytes, limitBytes),
        async loadDiversityContext() {
          const [existingCases, existingRoles, existingBatchMeta] = await Promise.all([
            fetchAllRows<ExistingCaseIndexRecord>((from, to) =>
              supabaseAdmin.from('corpus_index_cases').select('cid, batch_id, root_cid, is_root, raw_sha256, norm_sha256, view_json').range(from, to)
            ),
            fetchAllRows<{ input_sha256: string; target_sha256: string; batch_id: string }>((from, to) =>
              supabaseAdmin.from('corpus_role_targets').select('input_sha256, target_sha256, batch_id').range(from, to)
            ),
            fetchAllRows<{ batch_id: string; uploaded_by: string | null }>((from, to) =>
              supabaseAdmin.from('corpus_index_batches').select('batch_id, uploaded_by').range(from, to)
            ),
          ]);
          const owners = new Map(existingBatchMeta.map((b) => [b.batch_id, b.uploaded_by]));
          for (const c of existingCases) c.uploaded_by = owners.get(c.batch_id) ?? null;
          return { existingCases, existingRoles };
        },
        assessDiversity: (screened, existingCases, existingRoles, callerId, allowMatch) =>
          assessDiversityAgainstIndex(screened, existingCases, existingRoles, callerId, allowMatch),
        async commitScreenedBatch(payload) {
          const { data, error } = await supabaseAdmin.rpc('commit_screened_corpus_batch', { p_payload: payload });
          if (error || !data) {
            return { ok: false, ambiguous: true, http_status: 503, code: 'commit_outcome_unknown', message: error?.message };
          }
          return data;
        },
        async updateSerialStoragePath(uploadId, newStoragePath, expectedOldPath) {
          const { data, error } = await supabaseAdmin.rpc('update_corpus_serial_storage_path', {
            p_upload_id: uploadId,
            p_new_storage_path: newStoragePath,
            p_expected_old_path: expectedOldPath,
          });
          if (error) return { ok: false, error: error.message || 'Failed updating storage path' };
          if (!data || data.ok !== true) return { ok: false, error: String(data?.error || 'Failed persisting storage path') };
          return { ok: true };
        },
        async rollbackCommit(batchId, uploadId) {
          await supabaseAdmin.rpc('rollback_interrupted_corpus_commit', { p_batch_id: batchId, p_upload_id: uploadId });
        },
        async loadCoverage() {
          const { coverage } = await loadCoverageContext(supabaseAdmin);
          return coverage as Record<string, unknown>;
        },
        randomUuid: () => crypto.randomUUID(),
      };
      const allowMatchIds = caller.isAdmin && req.headers.get('X-Allow-Match-Ids') !== 'false';
      const result = action === 'cli_prepare_signed_upload'
        ? await handleCliPrepareSignedUpload(signedAdapter, caller, bodyParams)
        : await handleCliCommitSignedUpload(signedAdapter, caller, bodyParams, allowMatchIds);
      if (result.httpStatus >= 400) {
        const errCode = typeof result.body?.code === 'string' ? result.body.code : 'signed_upload_failed';
        if (errCode !== 'duplicate') {
          const errText =
            (Array.isArray(result.body?.defects) && result.body.defects[0]
              ? String(result.body.defects[0])
              : '') ||
            (typeof result.body?.error === 'string' ? result.body.error : '') ||
            (typeof result.body?.message === 'string' ? result.body.message : '') ||
            `Signed CLI upload failed (${result.httpStatus})`;
          await captureServerUploadFailure(supabaseAdmin, caller, {
            source: 'cli',
            stage: 'cli_upload',
            errorCode: errCode,
            fileName: typeof bodyParams.original_filename === 'string' ? bodyParams.original_filename : 'corpus.zip',
            fileSizeBytes: typeof bodyParams.file_size_bytes === 'number' ? bodyParams.file_size_bytes : null,
            fileSha256: typeof bodyParams.source_sha256 === 'string' ? bodyParams.source_sha256 : null,
            batchId: typeof bodyParams.batch_id === 'string' ? bodyParams.batch_id : null,
            errorMessage: errText,
            diagnostics: { action, http_status: result.httpStatus, defects: result.body?.defects ?? [] },
          });
        }
      }
      return jsonResponse(result.body, result.httpStatus);
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload -> Staged ZIP Screening, Repairs & Publish
    // -------------------------------------------------------------------------
    const contentType = (req.headers.get('Content-Type') || '').toLowerCase();
    let rawBytes: Uint8Array;
    let originalFilename = req.headers.get('X-Original-Filename')?.trim() || 'corpus.zip';
    let datasetName = req.headers.get('X-Dataset-Name')?.trim() || 'default-corpus';
    let modelVersion = req.headers.get('X-Model-Version')?.trim() || 'v1.0';

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      const fileEntry = form.get('file');
      if (!(fileEntry instanceof File)) {
        return jsonResponse(
          { code: 'zip_body_required', error: 'Multipart upload must include a .zip file field.', training_authorized: false },
          400
        );
      }
      if (fileEntry.size > maxUploadBytes) {
        return jsonResponse(
          { code: 'upload_too_large', error: `Archive exceeds ${maxUploadBytes} bytes limit.`, training_authorized: false },
          413
        );
      }
      originalFilename = String(form.get('original_filename') || fileEntry.name || originalFilename);
      datasetName = String(form.get('dataset_name') || datasetName);
      modelVersion = String(form.get('model_version') || modelVersion);
      rawBytes = new Uint8Array(await fileEntry.arrayBuffer());
    } else if (
      contentType.includes('application/zip') ||
      contentType.includes('application/x-zip-compressed') ||
      contentType.includes('application/octet-stream') ||
      contentType === ''
    ) {
      const clHeader = Number(req.headers.get('Content-Length') || '0');
      if (clHeader > maxUploadBytes) {
        return jsonResponse(
          { code: 'upload_too_large', error: `Archive exceeds ${maxUploadBytes} bytes limit.`, training_authorized: false },
          413
        );
      }
      rawBytes = new Uint8Array(await req.arrayBuffer());
    } else {
      return jsonResponse(
        { code: 'unsupported_media_type', error: 'Expected application/zip or multipart/form-data body.', training_authorized: false },
        415
      );
    }

    originalFilename = originalFilename.trim().slice(0, 180) || 'corpus.zip';
    datasetName = datasetName.trim().slice(0, 80) || 'default-corpus';
    modelVersion = modelVersion.trim().slice(0, 40) || 'v1.0';
    if (!originalFilename.toLowerCase().endsWith('.zip')) {
      return jsonResponse(
        { code: 'invalid_extension', error: 'Only .zip corpus archives are accepted.', training_authorized: false },
        400
      );
    }

    if (rawBytes.length === 0) {
      return jsonResponse(
        { code: 'zip_body_required', error: 'Send one nonempty application/zip archive.', training_authorized: false },
        400
      );
    }
    if (rawBytes.length > maxUploadBytes) {
      return jsonResponse(
        { code: 'upload_too_large', error: `Archive exceeds ${maxUploadBytes} bytes limit.`, training_authorized: false },
        413
      );
    }

    // Check reconciliation gate before staging/admitting
    await auditStorageAndIndexReadOnly(supabaseAdmin);
    const { stateRow: preState } = await loadCoverageContext(supabaseAdmin);
    if (preState.index_status !== 'ready') {
      return jsonResponse(
        {
          code: 'index_incomplete',
          index_status: preState.index_status,
          last_reconciled_at: preState.last_reconciled_at,
          publication_withheld: true,
          training_authorized: false,
          error: 'Publication withheld while corpus index scan is partial or stale.',
        },
        503
      );
    }

    // Stream/store immutable original bytes to private corpus-staging bucket
    const sourceSha = await sha256Hex(rawBytes);
    const origStagePath = `originals/${sourceSha}.zip`;
    await supabaseAdmin.storage
      .from('corpus-staging')
      .upload(origStagePath, rawBytes, { contentType: 'application/zip', upsert: false });

    await supabaseAdmin.from('corpus_staging').insert({
      uploaded_by: caller.userId,
      source_sha256: sourceSha,
      storage_path: origStagePath,
      file_size_bytes: rawBytes.length,
      status: 'staged',
    });

    // Optional external Python static-suite sidecar bridge if configured
    const staticWorkerUrl = Deno.env.get('CRAFTLY_STATIC_WORKER_URL')?.trim();
    if (staticWorkerUrl) {
      await fetch(`${staticWorkerUrl.replace(/\/+$/, '')}/health`).catch(() => null);
    }

    // Screen r12.1-zip/1 archive deterministically (legacy formats rejected)
    let screened;
    try {
      screened = await screenR12Archive(rawBytes, maxUploadBytes);
    } catch (err) {
      const reason = err instanceof Error ? err.message : `Invalid ${R12_FORMAT_VERSION} ZIP archive`;
      await captureServerUploadFailure(supabaseAdmin, caller, {
        source: caller.authMethod === 'cli_key' ? 'cli' : 'server',
        stage: 'preflight',
        errorCode: 'invalid_archive',
        fileName: originalFilename,
        fileSizeBytes: rawBytes.length,
        fileSha256: sourceSha,
        errorMessage: reason,
        diagnostics: { dataset_name: datasetName, model_version: modelVersion },
      });
      return jsonResponse(
        {
          code: 'invalid_archive',
          decision: 'REVIEW',
          message: `Archive failed ${R12_FORMAT_VERSION} validation.`,
          defects: [reason],
          source_sha256: sourceSha,
          training_authorized: false,
          next_action: `Correct the listed defect and package strictly as ${R12_FORMAT_VERSION} (manifest.json + cases.jsonl + exhibits/ + programs/).`,
        },
        422
      );
    }

    // Check existing index & role targets persistently in Postgres
    const [existingCases, existingRoles] = await Promise.all([
      fetchAllRows<ExistingCaseIndexRecord>((from, to) =>
        supabaseAdmin
          .from('corpus_index_cases')
          .select('cid, batch_id, root_cid, is_root, raw_sha256, norm_sha256, view_json')
          .range(from, to)
      ),
      fetchAllRows<{ input_sha256: string; target_sha256: string; batch_id: string }>((from, to) =>
        supabaseAdmin
          .from('corpus_role_targets')
          .select('input_sha256, target_sha256, batch_id')
          .range(from, to)
      ),
    ]);

    // Check fast idempotent replay before similarity checks using safe parameterized queries
    if (!SAFE_BATCH_ID_REGEX.test(screened.batch_id)) {
      return jsonResponse(
        {
          code: 'invalid_archive',
          decision: 'REVIEW',
          message: 'Manifest batch_id contains invalid characters.',
          training_authorized: false,
        },
        422
      );
    }
    const [{ data: existingByBatchId }, { data: existingBySha }] = await Promise.all([
      supabaseAdmin
        .from('corpus_index_batches')
        .select('batch_id, source_sha256, projection_hash, receipt, published_corpus_seq')
        .eq('batch_id', screened.batch_id)
        .eq('indexed_active', true)
        .maybeSingle(),
      supabaseAdmin
        .from('corpus_index_batches')
        .select('batch_id, source_sha256, projection_hash, receipt, published_corpus_seq')
        .eq('source_sha256', screened.source_sha256)
        .eq('indexed_active', true)
        .maybeSingle(),
    ]);
    const existingBatch = existingByBatchId ?? existingBySha;

    if (existingBatch) {
      if (
        existingBatch.batch_id === screened.batch_id &&
        existingBatch.source_sha256 === screened.source_sha256 &&
        existingBatch.projection_hash === screened.projection_hash
      ) {
        const { coverage } = await loadCoverageContext(supabaseAdmin);
        return jsonResponse(
          {
            ...(existingBatch.receipt as Record<string, unknown>),
            code: 'already_indexed',
            decision: 'EXISTING',
            idempotent: true,
            corpus_seq: existingBatch.published_corpus_seq,
            filename: formatSerialFilename(existingBatch.published_corpus_seq),
            coverage,
            training_authorized: false,
          },
          200
        );
      }
      return jsonResponse(
        {
          code: 'identity_conflict',
          decision: 'CONFLICT',
          message: 'The batch identity conflicts with a previously registered archive.',
          batch_id: screened.batch_id,
          source_sha256: screened.source_sha256,
          training_authorized: false,
        },
        409
      );
    }

    const batchOwners = new Map<string, string | null>();
    const existingBatchMeta = await fetchAllRows<{ batch_id: string; uploaded_by: string | null }>((from, to) =>
      supabaseAdmin.from('corpus_index_batches').select('batch_id, uploaded_by').range(from, to)
    );
    for (const row of existingBatchMeta) batchOwners.set(row.batch_id, row.uploaded_by);
    for (const c of existingCases) c.uploaded_by = batchOwners.get(c.batch_id) ?? null;

    const allowMatchIds =
      caller.isAdmin && req.headers.get('X-Allow-Match-Ids') !== 'false';
    const diversity = assessDiversityAgainstIndex(
      screened,
      existingCases,
      existingRoles,
      caller.userId,
      allowMatchIds
    );

    if (diversity.decision !== 'PASS') {
      const { coverage } = await loadCoverageContext(supabaseAdmin);
      if (diversity.decision === 'REJECT') {
        return jsonResponse(
          {
            code: 'repeated_workflow',
            decision: 'REJECT',
            message: REPEAT_AUTHOR_MESSAGE,
            batch_id: screened.batch_id,
            source_sha256: screened.source_sha256,
            affected_cases: diversity.exactMatches.map((m) => m.submitted_case_id),
            overlap: {
              exact_case_count: diversity.exactMatches.length,
              near_case_count: diversity.nearMatches.length,
              exact: diversity.exactMatches,
              near: diversity.nearMatches,
            },
            repairs: screened.events.filter((e) => e.level === 'repair'),
            next_generation_hint: GENERATION_TIP,
            coverage,
            training_authorized: false,
          },
          409
        );
      }

      return jsonResponse(
        {
          code: diversity.roleConflicts.length > 0 && diversity.nearMatches.length === 0
            ? 'conflicting_role_targets'
            : 'similar_workflow',
          decision: 'REVIEW',
          message:
            diversity.roleConflicts.length > 0 && diversity.nearMatches.length === 0
              ? 'Identical visible EXTRACT or TRACE input has conflicting targets.'
              : 'Submitted cases resemble indexed work or swap parameters. Review overlap signals and offer method difference for review.',
          batch_id: screened.batch_id,
          source_sha256: screened.source_sha256,
          overlap: {
            exact_case_count: 0,
            near_case_count: diversity.nearMatches.length,
            exact: [],
            near: diversity.nearMatches,
          },
          role_target_conflict: diversity.roleConflicts.length > 0 ? diversity.roleConflicts : undefined,
          repairs: screened.events.filter((e) => e.level === 'repair'),
          next_generation_hint: GENERATION_TIP,
          coverage,
          training_authorized: false,
        },
        422
      );
    }

    // Stage repaired candidate archive before atomic Postgres commit
    const candStagePath = `candidates/${screened.candidate_sha256}.zip`;
    await supabaseAdmin.storage
      .from('corpus-staging')
      .upload(candStagePath, screened.repaired_bytes, { contentType: 'application/zip', upsert: false });

    const sanitizedBase = originalFilename.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.+/g, '.');
    const sanitizedName = sanitizedBase.toLowerCase().endsWith('.zip')
      ? sanitizedBase
      : `${sanitizedBase}.zip`;
    const uploadBatchUuid = UUID_REGEX.test(screened.batch_id)
      ? screened.batch_id
      : crypto.randomUUID();
    // Per-request suffix: concurrent retries of the same batch must never share (and
    // later delete) one staged object that another request's committed row points to.
    const stagedArchivePath = `${caller.userId}/.staged_commit_${uploadBatchUuid}_${crypto.randomUUID().slice(0, 8)}.zip`;

    // Stage verified blob in corpus-archives BEFORE inserting into corpus_uploads
    const { error: stageArcErr } = await supabaseAdmin.storage
      .from('corpus-archives')
      .upload(stagedArchivePath, screened.repaired_bytes, {
        contentType: 'application/zip',
        upsert: true,
      });
    if (stageArcErr) {
      await captureServerUploadFailure(supabaseAdmin, caller, {
        source: caller.authMethod === 'cli_key' ? 'cli' : 'server',
        stage: 'storage',
        errorCode: 'archive_stage_failed',
        fileName: originalFilename,
        fileSizeBytes: rawBytes.length,
        fileSha256: sourceSha,
        batchId: screened.batch_id,
        errorMessage: stageArcErr.message || 'Failed staging archive in corpus-archives',
      });
      return jsonResponse({ error: stageArcErr.message || 'Failed staging archive object' }, 503);
    }

    const receiptBase = {
      code: 'screened_candidate',
      decision: 'PASS',
      format_version: R12_FORMAT_VERSION,
      message: `Passed static screening for ${R12_FORMAT_VERSION} candidate intake.`,
      batch_id: screened.batch_id,
      source_sha256: screened.source_sha256,
      candidate_sha256: screened.candidate_sha256,
      case_count: screened.case_count,
      role_row_count: screened.role_row_count,
      r12_summary: screened.summary,
      repairs: screened.events.filter((e) => e.level === 'repair'),
      novelty: {
        primary_cases_added: screened.cases.filter((c) => c.is_root).length,
        linked_variants_added: screened.cases.filter((c) => !c.is_root).length,
        dimensions: Array.from(
          new Set(
            screened.cases.flatMap((c) => [
              ...(c.novelty_signals?.decision ? [`decision:${c.novelty_signals.decision}`] : []),
              ...(c.novelty_signals?.sources_of_authority ?? []).map((a) => `authority:${a}`),
              ...(c.novelty_signals?.evidence_conflicts ?? []).map((e) => `conflict:${e}`),
              ...(c.novelty_signals?.verification_methods ?? []).map((m) => `method:${m}`),
            ])
          )
        ),
      },
      training_authorized: false,
    };

    const { data: rpcResult, error: rpcError } = await supabaseAdmin.rpc('commit_screened_corpus_batch', {
      p_payload: {
        batch_id: screened.batch_id,
        upload_batch_uuid: uploadBatchUuid,
        source_sha256: screened.source_sha256,
        candidate_sha256: screened.candidate_sha256,
        content_sha256: screened.content_sha256,
        case_raw_hashes: screened.case_raw_hashes,
        projection_hash: screened.projection_hash,
        mode: 'admit',
        uploaded_by: caller.userId,
        original_filename: originalFilename,
        dataset_name: datasetName,
        model_version: modelVersion,
        storage_path: stagedArchivePath,
        stage_first: true,
        original_storage_path: origStagePath,
        candidate_storage_path: candStagePath,
        file_size_bytes: screened.repaired_bytes.length,
        format_version: R12_FORMAT_VERSION,
        r12_summary: screened.summary,
        case_count: screened.case_count,
        role_row_count: screened.role_row_count,
        events: screened.events,
        cases: screened.cases,
        role_pairs: screened.role_pairs,
        receipt: receiptBase,
      },
    });

    if (rpcError || !rpcResult) {
      // The transaction may have committed before the error reached us, in which case the
      // new row points at stagedArchivePath. Keep the object: orphan pruning removes it later
      // only if no row references it.
      console.error('[corpus-upload] commit_screened_corpus_batch failed:', rpcError);
      await captureServerUploadFailure(supabaseAdmin, caller, {
        source: caller.authMethod === 'cli_key' ? 'cli' : 'server',
        stage: 'db_commit',
        errorCode: 'atomic_commit_failed',
        fileName: originalFilename,
        fileSizeBytes: rawBytes.length,
        fileSha256: sourceSha,
        batchId: screened.batch_id,
        errorMessage: rpcError?.message || 'Atomic commit failed',
      });
      return jsonResponse(
        {
          code: 'commit_outcome_unknown',
          error: 'Atomic commit outcome unknown; retry the upload (retries are idempotent).',
        },
        503
      );
    }

    if (!rpcResult.ok) {
      await supabaseAdmin.storage.from('corpus-archives').remove([stagedArchivePath]).catch(() => null);
      const { coverage } = await loadCoverageContext(supabaseAdmin);
      return jsonResponse(
        {
          code: rpcResult.code,
          message: rpcResult.message || REPEAT_AUTHOR_MESSAGE,
          batch_id: screened.batch_id,
          source_sha256: screened.source_sha256,
          next_generation_hint: GENERATION_TIP,
          coverage,
          training_authorized: false,
        },
        rpcResult.http_status || 409
      );
    }

    if (rpcResult.idempotent) {
      await supabaseAdmin.storage.from('corpus-archives').remove([stagedArchivePath]).catch(() => null);
      const { coverage } = await loadCoverageContext(supabaseAdmin);
      return jsonResponse(
        {
          ...(rpcResult.receipt || {}),
          code: 'already_indexed',
          decision: 'EXISTING',
          idempotent: true,
          corpus_seq: rpcResult.corpus_seq,
          filename: formatSerialFilename(rpcResult.corpus_seq),
          coverage,
          training_authorized: false,
        },
        200
      );
    }

    const fallbackSerialPath = `${caller.userId}/${Date.now()}_${sanitizedName}`;
    const targetPublishPath =
      typeof rpcResult.target_storage_path === 'string' && rpcResult.target_storage_path.trim()
        ? rpcResult.target_storage_path.trim()
        : buildCanonicalSerialStoragePath(caller.userId, rpcResult.corpus_seq) || fallbackSerialPath;

    let pubErrMsg: string | null = null;
    if (stagedArchivePath !== targetPublishPath) {
      const { error: mvErr } = await supabaseAdmin.storage
        .from('corpus-archives')
        .move(stagedArchivePath, targetPublishPath);
      if (mvErr) {
        pubErrMsg = mvErr.message;
      } else if (rpcResult.upload_id) {
        const { data: updData, error: updErr } = await supabaseAdmin.rpc('update_corpus_serial_storage_path', {
          p_upload_id: rpcResult.upload_id,
          p_new_storage_path: targetPublishPath,
          p_expected_old_path: stagedArchivePath,
        });
        if (updErr || !updData || updData.ok !== true) {
          pubErrMsg = updErr?.message || String(updData?.error || 'Failed persisting canonical storage path');
          await supabaseAdmin.storage.from('corpus-archives').move(targetPublishPath, stagedArchivePath).catch(() => null);
        }
      }
    }

    if (pubErrMsg) {
      await captureServerUploadFailure(supabaseAdmin, caller, {
        source: caller.authMethod === 'cli_key' ? 'cli' : 'server',
        stage: 'storage',
        errorCode: 'publish_interrupted',
        fileName: originalFilename,
        fileSizeBytes: rawBytes.length,
        fileSha256: sourceSha,
        batchId: screened.batch_id,
        errorMessage: `Storage publish interrupted (${pubErrMsg})`,
      });
      await supabaseAdmin.rpc('rollback_interrupted_corpus_commit', {
        p_batch_id: screened.batch_id,
        p_upload_id: rpcResult.upload_id,
      });
      await supabaseAdmin.storage.from('corpus-archives').remove([stagedArchivePath]).catch(() => null);
      return jsonResponse(
        {
          code: 'publish_interrupted',
          error: `Storage publish interrupted (${pubErrMsg}); retry the same upload cleanly.`,
          training_authorized: false,
        },
        503
      );
    }

    const { coverage } = await loadCoverageContext(supabaseAdmin);
    return jsonResponse(
      {
        ...receiptBase,
        corpus_seq: rpcResult.corpus_seq,
        filename: formatSerialFilename(rpcResult.corpus_seq),
        event_id: rpcResult.event_id,
        next_generation_hint: GENERATION_TIP,
        coverage,
      },
      201
    );
  } catch (err) {
    if (err instanceof IntakeError) {
      if (activeAdmin && activeCaller) {
        await captureServerUploadFailure(activeAdmin, activeCaller, {
          source: activeCaller.authMethod === 'api_key' ? 'cli' : 'server',
          stage: activeAction ? 'finalize' : 'preflight',
          errorCode: 'intake_error',
          errorMessage: err.message,
          diagnostics: { action: activeAction || 'direct_upload' },
        });
      }
      return jsonResponse({ error: err.message, training_authorized: false }, 400);
    }
    console.error('[corpus-upload] Unexpected error:', err);
    if (activeAdmin && activeCaller) {
      await captureServerUploadFailure(activeAdmin, activeCaller, {
        source: activeCaller.authMethod === 'api_key' ? 'cli' : 'server',
        stage: activeAction ? 'finalize' : 'preflight',
        errorCode: 'unexpected_server_error',
        errorMessage: err instanceof Error ? err.message : 'Unexpected server error',
        diagnostics: { action: activeAction || 'direct_upload' },
      });
    }
    return jsonResponse({ error: 'Unexpected server error', training_authorized: false }, 500);
  }
});
