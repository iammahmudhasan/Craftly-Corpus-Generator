import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { IntakeError, MAX_CRAFTLY_UPLOAD_BYTES } from './static_worker.ts';
import { captureServerUploadFailure } from './upload_diagnostics.ts';
import { handleRecoverStagedUploads } from './staged_recovery_handler.ts';
import { handleOffloadArchivesToR2 } from './r2_offload.ts';
import { handleVaultSync } from './r2_vault.ts';
import { corsHeaders, jsonResponse } from './upload_http.ts';
import { authenticateCaller } from './caller_auth.ts';
import { freshCodeGate } from './fresh_code_gate.ts';
import { sweepUnscreenedUploads } from './server_screen.ts';
import { finalizeForRecovery } from './status_adapters.ts';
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
import { readApiZipBody } from './api_zip_body.ts';
import { drainRefusedBody } from './drain_body.ts';
import { screenApiZip } from './api_zip_screen.ts';
import { publishApiZip } from './api_zip_publish.ts';
import {
  handleCliKeysList,
  handleContributors,
  handleLeaderboard,
  handleCliBugReportsList,
  handleCliBugReportSubmit,
  handleMyCliBugReports,
  handleUploadDiagnosticsList,
  handleUploadDiagnosticsWrite,
} from './directory_routes.ts';
import {
  handleR2Health,
  handleOffloadArchives,
  handleArchiveLinksRoute,
  handleRecoverStaged,
  handleDiscardStaged,
} from './storage_ops_routes.ts';
import { nearDatabase } from '../_shared/near_database.ts';
import { withEdgeErrorLog } from '../_shared/edge_errors.ts';
import { TASK_ACTIONS, TASK_RUNNER_ACTIONS, handleTaskQueue, handleTaskRoute } from './coding_task_routes.ts';
import { looksLikeGithubOidc, verifyGithubOidc } from './github_oidc.ts';
import { UPLOAD_ONLY_FORBIDDEN, isUploadOnlyAction } from './upload_scope.ts';
import { handleCaseHashes } from './case_hashes_route.ts';
import { FEEDBACK_ACTIONS, handleFeedback } from './feedback_routes.ts';
import { emptyFeedbackTrash } from './feedback_store.ts';
import { handleIntakeHashes, sweepIntakeHashes } from './intake_hashes_route.ts';
import { recordRejectedUploadKey, recordUnreportedUploadFailure, type UploadFailureCaller } from './upload_failure_net.ts';


interface RequestState {
  // deno-lint-ignore no-explicit-any
  admin: any;
  caller: UploadFailureCaller | null;
  action: string;
}

// Every error response to an upload that no route recorded goes to upload_diagnostics.
Deno.serve(nearDatabase('corpus-upload', withEdgeErrorLog('corpus-upload', async (req: Request): Promise<Response> => {
  const state: RequestState = { admin: null, caller: null, action: '' };
  const response = await drainRefusedBody(req, await handleRequest(req, state));
  if (state.admin && state.caller) {
    return await recordUnreportedUploadFailure(state.admin, state.caller, req, state.action, response);
  }
  return response;
})));

async function handleRequest(req: Request, state: RequestState): Promise<Response> {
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
  let activeCaller: { userId: string; isAdmin: boolean; authMethod: string; uploadOnly: boolean } | null = null;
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
    state.admin = supabaseAdmin;

    // pg_cron: recover browser uploads whose commit never happened (no user session).
    const recoverySecret = req.headers.get('x-recovery-secret');
    const scheduledAction = new URL(req.url).searchParams.get('action');
    if (
      req.method === 'POST' &&
      recoverySecret &&
      (scheduledAction === 'recover_staged_uploads' || scheduledAction === 'offload_archives_to_r2' || scheduledAction === 'screen_uploads' || scheduledAction === 'intake_hash_sweep' || scheduledAction === 'vault_sync')
    ) {
      const { data: valid } = await supabaseAdmin.rpc('verify_staged_recovery_secret', { p_secret: recoverySecret });
      if (valid !== true) return jsonResponse({ error: 'Forbidden' }, 403);
      if (scheduledAction === 'screen_uploads') return jsonResponse(await sweepUnscreenedUploads(supabaseAdmin), 200);
      if (scheduledAction === 'intake_hash_sweep') return jsonResponse(await sweepIntakeHashes(supabaseAdmin), 200);
      if (scheduledAction === 'vault_sync') await emptyFeedbackTrash(supabaseAdmin);
      if (scheduledAction === 'vault_sync') return jsonResponse(await handleVaultSync(supabaseAdmin), 200);
      if (scheduledAction === 'offload_archives_to_r2') {
        return jsonResponse(await handleOffloadArchivesToR2(supabaseAdmin, {}, true), 200);
      }
      return jsonResponse(await handleRecoverStagedUploads(supabaseAdmin, finalizeForRecovery(supabaseAdmin), {}, true), 200);
    }

    // Coding-task runner: GitHub Actions OIDC token, no user session (ADR 0014).
    const bearer = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (scheduledAction && TASK_RUNNER_ACTIONS.includes(scheduledAction) && looksLikeGithubOidc(bearer)) {
      const oidc = await verifyGithubOidc(bearer);
      if (!oidc.ok) return jsonResponse({ code: 'runner_unauthorized', error: oidc.reason }, 401);
      return await handleTaskQueue(req, supabaseAdmin, scheduledAction, { via: 'github_oidc', claims: oidc.claims });
    }

    const requestedAction = scheduledAction?.trim().toLowerCase() || '';
    const caller = await authenticateCaller(req, supabaseAdmin, (ownerId, reason) =>
      recordRejectedUploadKey(supabaseAdmin, ownerId, req, requestedAction, reason)
    );
    if (caller instanceof Response) return caller;
    activeCaller = caller;
    state.caller = caller;

    const url = new URL(req.url);
    const maxUploadBytes = Number(Deno.env.get('CRAFTLY_MAX_UPLOAD_BYTES') || MAX_CRAFTLY_UPLOAD_BYTES) || MAX_CRAFTLY_UPLOAD_BYTES;
    const action = url.searchParams.get('action')?.trim().toLowerCase() || '';
    activeAction = action;
    state.action = action;
    const ctx: RouteContext = { req, url, action, caller, supabaseAdmin, serviceRoleKey, maxUploadBytes };

    // Upload-only contributor keys: uploads and nothing else.
    if (caller.uploadOnly && !isUploadOnlyAction(req.method, action)) {
      return jsonResponse(UPLOAD_ONLY_FORBIDDEN, 403);
    }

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

    const unconfirmed = await freshCodeGate(ctx);
    if (unconfirmed) return unconfirmed;

    // Coding-task packages (ADR 0014): admin upload, status and queue.
    if (TASK_ACTIONS.includes(action)) {
      return await handleTaskRoute(ctx);
    }

    // -------------------------------------------------------------------------
    // GET /functions/v1/corpus-upload?action=cli_keys -> Admin CLI key list (owner flags, no secrets)
    // -------------------------------------------------------------------------
    if (req.method === 'GET' && action === 'cli_keys') {
      return await handleCliKeysList(ctx);
    }

    // -------------------------------------------------------------------------
    // GET /functions/v1/corpus-upload?action=contributors -> Admin contributor directory
    // -------------------------------------------------------------------------
    if (req.method === 'GET' && action === 'contributors') {
      return await handleContributors(ctx);
    }

    // -------------------------------------------------------------------------
    // GET /functions/v1/corpus-upload?action=leaderboard -> Live corpus leaderboard (all authenticated users)
    // -------------------------------------------------------------------------
    if (req.method === 'GET' && action === 'leaderboard') {
      return await handleLeaderboard(ctx);
    }

    // -------------------------------------------------------------------------
    // GET|POST /functions/v1/corpus-upload?action=cli_bug_report|cli_bug_reports|cli_bug_report_update
    // Corpus CLI bug submission, listing, and admin/CEO status triage backed by workspace_feedback
    // -------------------------------------------------------------------------
    if (req.method === 'GET' && action === 'cli_bug_reports') {
      return await handleCliBugReportsList(ctx);
    }

    if (req.method === 'POST' && action === 'cli_bug_reports_mine') return await handleMyCliBugReports(ctx);
    if (req.method === 'POST' && FEEDBACK_ACTIONS.includes(action)) return await handleFeedback(ctx);
    if (req.method === 'POST' && action === 'case_hashes') return await handleCaseHashes(ctx);
    if (req.method === 'POST' && action === 'intake_hashes') return await handleIntakeHashes(ctx);

    if (req.method === 'POST' && (action === 'cli_bug_report' || action === 'cli_bug_report_update')) {
      return await handleCliBugReportSubmit(ctx);
    }

    // -------------------------------------------------------------------------
    // GET|POST /functions/v1/corpus-upload?action=upload_diagnostics|upload_diagnostics_report|upload_diagnostics_update
    // Automated upload failure telemetry & admin triage queue
    // -------------------------------------------------------------------------
    if (req.method === 'GET' && action === 'upload_diagnostics') {
      return await handleUploadDiagnosticsList(ctx);
    }

    if (
      req.method === 'POST' &&
      (action === 'upload_diagnostics_report' || action === 'upload_diagnostics_update')
    ) {
      return await handleUploadDiagnosticsWrite(ctx);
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
      return await handleR2Health(ctx);
    }

    // POST ?action=offload_archives_to_r2 -> admin run of the R2 move job (dry_run defaults to true)
    if (action === 'offload_archives_to_r2') {
      return await handleOffloadArchives(ctx);
    }

    // POST ?action=archive_links -> signed download links (own folder, or any for admins)
    if (action === 'archive_links') {
      return await handleArchiveLinksRoute(ctx);
    }

    // POST ?action=recover_staged_uploads -> admin run (dry_run defaults to true)
    if (action === 'recover_staged_uploads') {
      return await handleRecoverStaged(ctx);
    }

    // POST ?action=discard_staged_uploads -> admin removes needs_attention staged objects (dry_run defaults to true)
    if (action === 'discard_staged_uploads') {
      return await handleDiscardStaged(ctx);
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
    const zipBody = await readApiZipBody(ctx);
    if (zipBody instanceof Response) return zipBody;
    const zipGate = await screenApiZip(ctx, zipBody);
    if (zipGate instanceof Response) return zipGate;
    return await publishApiZip(ctx, zipBody, zipGate);
  } catch (err) {
    if (err instanceof IntakeError) {
      if (activeAdmin && activeCaller) {
        await captureServerUploadFailure(activeAdmin, activeCaller, {
          source: activeCaller.authMethod === 'cli_key' ? 'cli' : 'server',
          stage: activeAction ? 'finalize' : 'preflight',
          errorCode: 'intake_error',
          errorMessage: err.message,
          diagnostics: { kind: 'content', action: activeAction || 'direct_upload' },
        });
      }
      return jsonResponse({ error: err.message, training_authorized: false }, 400);
    }
    console.error('[corpus-upload] Unexpected error:', err);
    if (activeAdmin && activeCaller) {
      await captureServerUploadFailure(activeAdmin, activeCaller, {
        source: activeCaller.authMethod === 'cli_key' ? 'cli' : 'server',
        stage: activeAction ? 'finalize' : 'preflight',
        errorCode: 'unexpected_server_error',
        errorMessage: err instanceof Error ? err.message : 'Unexpected server error',
        diagnostics: { kind: 'system', action: activeAction || 'direct_upload' },
      });
    }
    return jsonResponse({ error: 'Unexpected server error', training_authorized: false }, 500);
  }
}
