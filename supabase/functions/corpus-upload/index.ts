import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  assessDiversityAgainstIndex,
  buildCoverageSnapshot,
  type CoverageTargetRow,
  type ExistingCaseIndexRecord,
  GENERATION_TIP,
  IntakeError,
  MAX_CRAFTLY_UPLOAD_BYTES,
  REPEAT_AUTHOR_MESSAGE,
  screenV21Archive,
  sha256Hex,
} from './static_worker.ts';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-original-filename, x-dataset-name, x-model-version, x-allow-match-ids',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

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

async function authenticateCaller(
  req: Request,
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): Promise<{ userId: string; isAdmin: boolean } | Response> {
  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return jsonResponse({ error: 'Missing Authorization Bearer token.' }, 401);
  }

  // Path 1: Admin CLI API key (`cfk_...`)
  if (token.startsWith('cfk_')) {
    const keyHash = await sha256Hex(token);
    const { data: keyRow, error: keyErr } = await supabaseAdmin
      .from('cli_api_keys')
      .select('id, created_by, is_active, expires_at')
      .eq('key_hash', keyHash)
      .maybeSingle();

    if (keyErr) return jsonResponse({ error: keyErr.message }, 500);
    if (!keyRow || !keyRow.is_active) {
      return jsonResponse({ error: 'Unauthorized or revoked CLI API key.' }, 401);
    }
    if (keyRow.expires_at && new Date(keyRow.expires_at).getTime() < Date.now()) {
      return jsonResponse({ error: 'CLI API key has expired.' }, 401);
    }

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('role')
      .eq('id', keyRow.created_by)
      .maybeSingle();
    if (String(profile?.role || '').trim().toLowerCase() !== 'admin') {
      return jsonResponse({ error: 'Forbidden: CLI key creator must hold admin role.' }, 403);
    }

    await supabaseAdmin
      .from('cli_api_keys')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', keyRow.id);

    return { userId: keyRow.created_by, isAdmin: true };
  }

  // Path 2: Authenticated Supabase User JWT (Contributor or Admin)
  const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !authData?.user) {
    return jsonResponse({ error: 'Invalid or expired authentication session.' }, 401);
  }

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', authData.user.id)
    .maybeSingle();
  const isAdmin = String(profile?.role || '').trim().toLowerCase() === 'admin';
  return { userId: authData.user.id, isAdmin };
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
  const [targets, activeBatches, cases, recState] = await Promise.all([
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
    supabaseAdmin
      .from('corpus_reconciliation_state')
      .select('*')
      .eq('id', 'primary')
      .maybeSingle(),
  ]);

  const coverage = buildCoverageSnapshot(cases, targets as CoverageTargetRow[], activeBatches.length, options);
  const stateRow = recState.data ?? {
    index_status: 'ready',
    last_reconciled_at: null,
    missing_archives: [],
    unindexed_archives: [],
    removed_archives: [],
  };
  return { coverage, stateRow };
}

async function auditOrReconcileWithStorage(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  actorUserId: string,
  applyChanges: boolean
) {
  const [publishedUploads, indexedBatches] = await Promise.all([
    fetchAllRows<{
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
    }>((from, to) =>
      supabaseAdmin
        .from('corpus_uploads')
        .select('id, batch_id, uploaded_by, original_filename, storage_path, sha256, corpus_seq, dataset_name, model_version, file_size_bytes')
        .neq('status', 'failed')
        .order('corpus_seq', { ascending: true })
        .range(from, to)
    ),
    fetchAllRows<{
      batch_id: string;
      source_sha256: string;
      candidate_sha256: string | null;
      published_corpus_seq: number | null;
      indexed_active: boolean;
    }>((from, to) =>
      supabaseAdmin
        .from('corpus_index_batches')
        .select('batch_id, source_sha256, candidate_sha256, published_corpus_seq, indexed_active')
        .eq('indexed_active', true)
        .range(from, to)
    ),
  ]);

  const indexedBySeq = new Set(
    indexedBatches
      .map((b) => b.published_corpus_seq)
      .filter((s): s is number => typeof s === 'number')
  );
  const indexedBatchIds = new Set(indexedBatches.map((b) => b.batch_id));
  const publishedSeqs = new Set(
    publishedUploads.map((u) => u.corpus_seq).filter((s): s is number => typeof s === 'number')
  );

  const unindexed = publishedUploads.filter(
    (u) => !indexedBatchIds.has(u.batch_id) && (u.corpus_seq === null || !indexedBySeq.has(u.corpus_seq))
  );
  const removed = indexedBatches.filter(
    (b) => b.published_corpus_seq !== null && !publishedSeqs.has(b.published_corpus_seq)
  );

  if (!applyChanges) {
    if (unindexed.length > 0 || removed.length > 0) {
      await supabaseAdmin
        .from('corpus_reconciliation_state')
        .update({
          index_status: 'stale',
          storage_objects_count: publishedUploads.length,
          indexed_archives_count: indexedBatches.length,
          unindexed_archives: unindexed.map((u) => u.batch_id),
          removed_archives: removed.map((r) => r.batch_id),
        })
        .eq('id', 'primary');
    }
    return;
  }

  // Reconcile additions & removals cleanly
  const unindexedFailures: { batch_id: string; reason: string }[] = [];
  for (const rem of removed) {
    await supabaseAdmin.from('corpus_index_batches').delete().eq('batch_id', rem.batch_id);
    await supabaseAdmin.from('corpus_intake_events').insert({
      batch_id: rem.batch_id,
      event_type: 'reconciled_removal',
      actor_id: actorUserId,
    });
  }

  for (const up of unindexed) {
    try {
      const { data: blob, error: dlErr } = await supabaseAdmin.storage
        .from('corpus-archives')
        .download(up.storage_path);
      if (dlErr || !blob) {
        unindexedFailures.push({ batch_id: up.batch_id, reason: dlErr?.message || 'Missing storage object' });
        continue;
      }
      const rawBytes = new Uint8Array(await blob.arrayBuffer());
      const verifiedSha = await sha256Hex(rawBytes);
      if (up.sha256 && up.sha256 !== verifiedSha) {
        unindexedFailures.push({ batch_id: up.batch_id, reason: 'Storage digest mismatch' });
        continue;
      }
      const screened = await screenV21Archive(rawBytes, 32 << 20);
      await supabaseAdmin.rpc('commit_screened_corpus_batch', {
        p_payload: {
          batch_id: screened.batch_id,
          upload_batch_uuid: up.batch_id,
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
        },
      });
    } catch (err) {
      unindexedFailures.push({
        batch_id: up.batch_id,
        reason: err instanceof Error ? err.message : 'Failed baseline screening',
      });
    }
  }

  const nextStatus = unindexedFailures.length === 0 ? 'ready' : 'partial';
  await supabaseAdmin
    .from('corpus_reconciliation_state')
    .update({
      index_status: nextStatus,
      last_reconciled_at: new Date().toISOString(),
      storage_objects_count: publishedUploads.length,
      indexed_archives_count: publishedUploads.length - unindexedFailures.length,
      unindexed_archives: unindexedFailures,
      removed_archives: [],
    })
    .eq('id', 'primary');
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return jsonResponse(
      { code: 'method_not_allowed', allow: ['GET', 'POST'], training_authorized: false },
      405
    );
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Server missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' }, 500);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const caller = await authenticateCaller(req, supabaseAdmin);
    if (caller instanceof Response) return caller;

    const url = new URL(req.url);
    const maxUploadBytes = Number(Deno.env.get('CRAFTLY_MAX_UPLOAD_BYTES') || MAX_CRAFTLY_UPLOAD_BYTES) || MAX_CRAFTLY_UPLOAD_BYTES;
    const action = url.searchParams.get('action')?.trim().toLowerCase() || '';

    // -------------------------------------------------------------------------
    // GET /functions/v1/corpus-upload -> Pre-generation Coverage & Readiness Plan
    // -------------------------------------------------------------------------
    if (req.method === 'GET') {
      const doReconcile = url.searchParams.get('reconcile') === '1' && caller.isAdmin;
      await auditOrReconcileWithStorage(supabaseAdmin, caller.userId, doReconcile);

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
    // POST /functions/v1/corpus-upload?action=reconcile -> Admin Reconcile Hook
    // -------------------------------------------------------------------------
    if (action === 'reconcile') {
      if (!caller.isAdmin) {
        return jsonResponse({ error: 'Forbidden: reconciliation requires admin role.' }, 403);
      }
      await auditOrReconcileWithStorage(supabaseAdmin, caller.userId, true);
      const { coverage, stateRow } = await loadCoverageContext(supabaseAdmin);
      return jsonResponse({
        code: 'reconciled',
        index_status: stateRow.index_status,
        last_reconciled_at: stateRow.last_reconciled_at,
        coverage,
      });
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
    await auditOrReconcileWithStorage(supabaseAdmin, caller.userId, false);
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

    // Screen archive deterministically
    let screened;
    try {
      screened = await screenV21Archive(rawBytes, maxUploadBytes);
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Invalid V21 ZIP archive';
      return jsonResponse(
        {
          code: 'invalid_archive',
          decision: 'REVIEW',
          message: 'Archive could not be screened.',
          defects: [reason],
          source_sha256: sourceSha,
          training_authorized: false,
          next_action: 'Correct the listed defect in the original V21 archive and submit a newly sealed revision.',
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

    // Check fast idempotent replay before similarity checks
    const { data: existingBatch } = await supabaseAdmin
      .from('corpus_index_batches')
      .select('batch_id, source_sha256, projection_hash, receipt, published_corpus_seq')
      .or(`batch_id.eq.${JSON.stringify(screened.batch_id)},source_sha256.eq.${JSON.stringify(screened.source_sha256)}`)
      .eq('indexed_active', true)
      .maybeSingle();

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

    const sanitizedName = originalFilename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const publishedStoragePath = `${caller.userId}/${Date.now()}_${sanitizedName}`;
    const uploadBatchUuid = UUID_REGEX.test(screened.batch_id)
      ? screened.batch_id
      : crypto.randomUUID();

    const receiptBase = {
      code: 'screened_candidate',
      decision: 'PASS',
      message: 'Passed static screening for candidate intake.',
      batch_id: screened.batch_id,
      source_sha256: screened.source_sha256,
      candidate_sha256: screened.candidate_sha256,
      case_count: screened.case_count,
      role_row_count: screened.role_row_count,
      repairs: screened.events.filter((e) => e.level === 'repair'),
      novelty: {
        primary_cases_added: screened.cases.filter((c) => c.is_root).length,
        linked_variants_added: screened.cases.filter((c) => !c.is_root).length,
        dimensions: Array.from(
          new Set(
            screened.cases.flatMap((c) => [
              ...(c.novelty_signals.decision ? [`decision:${c.novelty_signals.decision}`] : []),
              ...c.novelty_signals.sources_of_authority.map((a) => `authority:${a}`),
              ...c.novelty_signals.evidence_conflicts.map((e) => `conflict:${e}`),
              ...c.novelty_signals.verification_methods.map((m) => `method:${m}`),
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
        projection_hash: screened.projection_hash,
        mode: 'admit',
        uploaded_by: caller.userId,
        original_filename: originalFilename,
        dataset_name: datasetName,
        model_version: modelVersion,
        storage_path: publishedStoragePath,
        original_storage_path: origStagePath,
        candidate_storage_path: candStagePath,
        file_size_bytes: screened.repaired_bytes.length,
        case_count: screened.case_count,
        role_row_count: screened.role_row_count,
        events: screened.events,
        cases: screened.cases,
        role_pairs: screened.role_pairs,
        receipt: receiptBase,
      },
    });

    if (rpcError || !rpcResult) {
      return jsonResponse({ error: rpcError?.message || 'Atomic commit failed' }, 500);
    }

    if (!rpcResult.ok) {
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

    // Upload repaired candidate archive into published corpus-archives bucket; roll back DB commit if interrupted!
    const { error: pubErr } = await supabaseAdmin.storage
      .from('corpus-archives')
      .upload(publishedStoragePath, screened.repaired_bytes, {
        contentType: 'application/zip',
        upsert: false,
      });

    if (pubErr) {
      await supabaseAdmin.rpc('rollback_interrupted_corpus_commit', {
        p_batch_id: screened.batch_id,
        p_upload_id: rpcResult.upload_id,
      });
      return jsonResponse(
        {
          code: 'publish_interrupted',
          error: `Storage publish interrupted (${pubErr.message}); retry the same upload cleanly.`,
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
    const message = err instanceof IntakeError || err instanceof Error ? err.message : 'Unexpected server error';
    return jsonResponse({ error: message, training_authorized: false }, 500);
  }
});
