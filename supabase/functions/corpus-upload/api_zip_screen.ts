import { type ApiZipBody } from './api_zip_body.ts';
import { caseShapeRefusal, TEMPLATED_CODE, TEMPLATED_NEXT_ACTION } from './case_shapes.ts';
import { auditStorageAndIndexReadOnly } from './index_reconcile_slice.ts';
import { checkerAdvice, type CheckerState, readCheckerState } from './r12_checker_stamp.ts';
import { R12_FORMAT_VERSION, screenR12Archive } from './r12_worker.ts';
import { type RouteContext } from './route_context.ts';
import { assessDiversityAgainstIndex, type ExistingCaseIndexRecord, GENERATION_TIP, readZipMembers, REPEAT_AUTHOR_MESSAGE, sha256Hex } from './static_worker.ts';
import { loadCoverageContext } from './storage_inventory.ts';
import { captureServerUploadFailure } from './upload_diagnostics.ts';
import { uploadCapacityRefusal } from './upload_capacity.ts';
import { formatSerialFilename, jsonResponse, ownBatchKey, SAFE_BATCH_ID_REGEX } from './upload_http.ts';

export type ScreenedR12Archive = Awaited<ReturnType<typeof screenR12Archive>>;

/** Result of screening: the archive passed every intake gate and may be published. */
export interface ApiZipScreened {
  screened: ScreenedR12Archive;
  sourceSha: string;
}

export async function screenApiZip(ctx: RouteContext, body: ApiZipBody): Promise<ApiZipScreened | Response> {
  const { req, caller, supabaseAdmin, maxUploadBytes } = ctx;
  const { rawBytes, originalFilename, datasetName, modelVersion } = body;
  // Check reconciliation gate before staging/admitting
  await auditStorageAndIndexReadOnly(supabaseAdmin);
  const { data: preState } = await supabaseAdmin
    .from('corpus_reconciliation_state')
    .select('index_status, last_reconciled_at')
    .eq('id', 'primary')
    .maybeSingle();
  if (preState && preState.index_status !== 'ready') {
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

  // Backpressure: while Supabase Storage is near its ceiling or this uploader already has
  // many archives waiting for R2, refuse with 503 + Retry-After before any work is done.
  const busy = await uploadCapacityRefusal(supabaseAdmin, caller.userId, caller.isAdmin);
  if (busy) return busy;

  // No copy goes to corpus-staging any more: the archive itself is stored once (corpus-archives,
  // then R2), and a rejected upload leaves nothing behind (load and security plan, 22 Dec 2026).
  const sourceSha = await sha256Hex(rawBytes);

  // Optional external Python static-suite sidecar bridge if configured
  const staticWorkerUrl = Deno.env.get('CRAFTLY_STATIC_WORKER_URL')?.trim();
  if (staticWorkerUrl) {
    await fetch(`${staticWorkerUrl.replace(/\/+$/, '')}/health`, { signal: AbortSignal.timeout(5_000) }).catch(() => null);
  }

  // What corpus_check.py left in the ZIP, read before the screen repairs anything.
  const checker: CheckerState = await readZipMembers(rawBytes, maxUploadBytes, { requireV21Roots: false }).then((z) => readCheckerState(z.members), () => 'missing' as const);
  const hint = checkerAdvice(checker);

  // Screen r12.1-zip/1 archive deterministically (legacy formats rejected)
  let screened;
  try {
    screened = await screenR12Archive(rawBytes, maxUploadBytes);
    screened.summary.checker = checker;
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
      diagnostics: { kind: 'content', checker, dataset_name: datasetName, model_version: modelVersion },
    });
    return jsonResponse(
      {
        code: 'invalid_archive',
        decision: 'REVIEW',
        message: `Archive failed ${R12_FORMAT_VERSION} validation.`,
        defects: [reason],
        source_sha256: sourceSha,
        checker,
        ...(hint ? { checker_advice: hint } : {}),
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
  // Another batch with the same batch_id is not this one (ADR 0060); the same file is.
  const ownKey = ownBatchKey(screened.batch_id, screened.source_sha256);
  const existingBatch = existingBySha;

  if (existingBatch) {
    if (
      [screened.batch_id, ownKey].includes(existingBatch.batch_id) &&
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
  if (existingByBatchId) screened.batch_id = ownKey;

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

  const templated = await caseShapeRefusal(supabaseAdmin, screened.summary, caller.userId);
  if (templated) {
    await captureServerUploadFailure(supabaseAdmin, caller, {
      source: caller.authMethod === 'cli_key' ? 'cli' : 'server',
      stage: 'preflight',
      errorCode: TEMPLATED_CODE,
      fileName: originalFilename,
      fileSizeBytes: rawBytes.length,
      fileSha256: sourceSha,
      batchId: screened.batch_id,
      errorMessage: templated,
      diagnostics: { kind: 'content', checker, dataset_name: datasetName, model_version: modelVersion },
    });
    return jsonResponse(
      {
        code: TEMPLATED_CODE,
        decision: 'REJECT',
        message: templated,
        defects: [templated],
        batch_id: screened.batch_id,
        source_sha256: screened.source_sha256,
        checker,
        ...(hint ? { checker_advice: hint } : {}),
        training_authorized: false,
        next_action: TEMPLATED_NEXT_ACTION,
      },
      422
    );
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
  return { screened, sourceSha };
}
