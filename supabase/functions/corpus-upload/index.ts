import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  assessDiversityAgainstIndex,
  type ExistingCaseIndexRecord,
  GENERATION_TIP,
  IntakeError,
  MAX_CRAFTLY_UPLOAD_BYTES,
  REPEAT_AUTHOR_MESSAGE,
  sha256Hex,
} from './static_worker.ts';
import { R12_FORMAT_VERSION, screenR12Archive } from './r12_worker.ts';
import { listAdminCliKeys } from './cli_keys_handler.ts';
import { buildCanonicalSerialStoragePath } from './serial_storage.ts';
import { listCliBugReports, submitCliBugReport, updateCliBugReportStatus } from './cli_bug_reports.ts';
import {
  captureServerUploadFailure,
  listUploadDiagnostics,
  submitUploadDiagnostic,
  updateUploadDiagnosticStatus,
} from './upload_diagnostics.ts';
import { handleDiscardStagedUploads, handleRecoverStagedUploads } from './staged_recovery_handler.ts';
import { r2HealthCheck } from '../_shared/r2_store.ts';
import { handleOffloadArchivesToR2 } from './r2_offload.ts';
import { handleArchiveLinks } from './archive_links_handler.ts';
import {
  corsHeaders,
  jsonResponse,
  formatSerialFilename,
  UUID_REGEX,
  SAFE_BATCH_ID_REGEX,
} from './upload_http.ts';
import { authenticateCaller } from './caller_auth.ts';
import { loadCoverageContext } from './storage_inventory.ts';
import { auditStorageAndIndexReadOnly } from './index_reconcile_slice.ts';
import { listContributorsSummary, listPublicLeaderboardEntries } from './contributors_summary.ts';
import { finalizeForRecovery } from './status_adapters.ts';
import { createSupabaseCliKeysAdapter } from './cli_keys_adapter.ts';
import { type RouteContext } from './route_context.ts';
import { handleAuditReference } from './audit_reference_route.ts';
import { handleGenerationPlan } from './generation_plan_route.ts';
import { handleCliKeysCreate, handleCliKeysLifecycle, handleCliSignedUpload } from './cli_routes.ts';
import {
  handleTrashRestore,
  handleTrainingStatus,
  handleQualityStatus,
  handleDelete,
} from './status_routes.ts';
import {
  handleReconcile,
  handleSerialBackfill,
  handleRepairStorageSwaps,
  handleCleanupOrphanedStorage,
} from './maintenance_routes.ts';
import { handleFinalizeSerialStorage } from './serial_finalize_route.ts';
import { handleFinalizeSerialStorageBatch } from './serial_finalize_batch_route.ts';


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
    const ctx: RouteContext = { req, url, action, caller, supabaseAdmin, serviceRoleKey, maxUploadBytes };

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
      return await handleAuditReference(ctx);
    }

    // -------------------------------------------------------------------------
    // GET /functions/v1/corpus-upload -> Pre-generation Coverage & Readiness Plan
    // -------------------------------------------------------------------------
    if (req.method === 'GET' && action) {
      return jsonResponse({ error: `Unknown GET action: ${action}`, code: 'unknown_action' }, 400);
    }

    if (req.method === 'GET') {
      return await handleGenerationPlan(ctx);
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=cli_keys_create -> Create key + encrypted owner secret
    // -------------------------------------------------------------------------
    if (req.method === 'POST' && action === 'cli_keys_create') {
      return await handleCliKeysCreate(ctx);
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
      return await handleCliKeysLifecycle(ctx);
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=trash|restore -> Move to Trash or Restore (Admin only)
    // -------------------------------------------------------------------------
    if (action === 'trash' || action === 'restore') {
      return await handleTrashRestore(ctx);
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
      return await handleTrainingStatus(ctx);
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
      return await handleQualityStatus(ctx);
    }

    // -------------------------------------------------------------------------
    // POST|DELETE /functions/v1/corpus-upload?action=delete -> Batch Storage + DB Delete (Admin only)
    // -------------------------------------------------------------------------
    if (action === 'delete') {
      return await handleDelete(ctx);
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=reconcile -> Bounded Admin Reconcile
    // -------------------------------------------------------------------------
    if (action === 'reconcile') {
      return await handleReconcile(ctx);
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=finalize_serial_storage -> Rename
    // a newly uploaded staging object to `<uploaded_by>/corpus_XXXXXX.zip`
    // -------------------------------------------------------------------------
    if (action === 'finalize_serial_storage') {
      return await handleFinalizeSerialStorage(ctx);
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=finalize_serial_storage_batch ->
    // High-throughput parallel rename of up to 100 uploaded staging objects
    // -------------------------------------------------------------------------
    if (action === 'finalize_serial_storage_batch') {
      return await handleFinalizeSerialStorageBatch(ctx);
    }

    // -------------------------------------------------------------------------
    // POST /functions/v1/corpus-upload?action=backfill_serial_storage|align_serial_storage -> Admin
    // fill missing serials (never renumbers) + bounded batch rename into canonical serial filenames
    // -------------------------------------------------------------------------
    if (action === 'backfill_serial_storage' || action === 'align_serial_storage') {
      return await handleSerialBackfill(ctx);
    }

    if (action === 'repair_storage_swaps') {
      return await handleRepairStorageSwaps(ctx);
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
      return await handleCleanupOrphanedStorage(ctx);
    }

    if (req.method === 'POST' && (action === 'cli_prepare_signed_upload' || action === 'cli_commit_signed_upload')) {
      return await handleCliSignedUpload(ctx);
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

    // Exact duplicates against live uploads (corpus_case_hashes). The legacy V21 index
    // (view_json, role targets) is no longer loaded into memory; see loadDiversityContext.
    const existingCases: ExistingCaseIndexRecord[] = [];
    const existingRoles: { input_sha256: string; target_sha256: string; batch_id: string }[] = [];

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

    const caseHashes = screened.cases.map((c) => c.raw_sha256).filter((h) => typeof h === 'string' && h.length > 0);
    if (caseHashes.length > 0) {
      const { data: dupSeq } = await supabaseAdmin.rpc('find_active_case_hash_upload', { p_hashes: caseHashes });
      if (typeof dupSeq === 'number') {
        return jsonResponse(
          {
            code: 'repeated_workflow',
            decision: 'REJECT',
            message: REPEAT_AUTHOR_MESSAGE,
            batch_id: screened.batch_id,
            source_sha256: screened.source_sha256,
            duplicate_of_corpus_seq: dupSeq,
            next_generation_hint: GENERATION_TIP,
            training_authorized: false,
          },
          409
        );
      }
    }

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
