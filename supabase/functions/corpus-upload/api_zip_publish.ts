import { type ApiZipBody } from './api_zip_body.ts';
import { type ApiZipScreened } from './api_zip_screen.ts';
import { publicSummary } from './case_shapes.ts';
import { afterResponse, copyUploadToR2 } from './direct_r2_copy.ts';
import { R12_FORMAT_VERSION } from './r12_worker.ts';
import { type RouteContext } from './route_context.ts';
import { buildCanonicalSerialStoragePath } from './serial_storage.ts';
import { GENERATION_TIP, REPEAT_AUTHOR_MESSAGE } from './static_worker.ts';
import { loadCoverageContext } from './storage_inventory.ts';
import { captureServerUploadFailure } from './upload_diagnostics.ts';
import { classifyCommitError, formatSerialFilename, jsonResponse, rpcWithBusyRetry, UUID_REGEX } from './upload_http.ts';

export async function publishApiZip(ctx: RouteContext, body: ApiZipBody, gate: ApiZipScreened): Promise<Response> {
  const { caller, supabaseAdmin } = ctx;
  const { rawBytes, originalFilename, datasetName, modelVersion } = body;
  const { screened, sourceSha } = gate;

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
    r12_summary: publicSummary(screened.summary),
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

  const { data: rpcResult, error: rpcError } = await rpcWithBusyRetry(async () => await supabaseAdmin.rpc('commit_screened_corpus_batch', {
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
      // The archive is stored once; the index points at it (as browser and signed uploads do).
      original_storage_path: stagedArchivePath,
      candidate_storage_path: stagedArchivePath,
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
  }));

  if (rpcError || !rpcResult) {
    // The transaction may have committed before the error reached us, in which case the
    // new row points at stagedArchivePath. Keep the object: orphan pruning removes it later
    // only if no row references it.
    console.error('[corpus-upload] commit_screened_corpus_batch failed:', rpcError);
    const kind = classifyCommitError(rpcError);
    // A busy refusal (commit slots full) is backpressure: the CLI retries and reports
    // only a final failure, so nothing is recorded here (upload_failure_net.ts).
    if (!(kind.definite && kind.retryable)) await captureServerUploadFailure(supabaseAdmin, caller, {
      source: caller.authMethod === 'cli_key' ? 'cli' : 'server',
      stage: 'db_commit',
      errorCode: 'atomic_commit_failed',
      fileName: originalFilename,
      fileSizeBytes: rawBytes.length,
      fileSha256: sourceSha,
      batchId: screened.batch_id,
      errorMessage: rpcError?.message || 'Atomic commit failed',
    });
    if (kind.definite) {
      // Rolled back: nothing was stored, so the staged object can go.
      await supabaseAdmin.storage.from('corpus-archives').remove([stagedArchivePath]).catch(() => null);
      return jsonResponse(
        {
          code: kind.retryable ? 'commit_busy' : 'atomic_commit_failed',
          error: kind.retryable
            ? 'The database was busy and nothing was stored; retry the upload.'
            : `The database refused the commit and nothing was stored: ${rpcError?.message || 'unknown error'}`,
          retryable: kind.retryable,
          ...(kind.retryable ? { retry_after_seconds: 5 } : {}),
        },
        kind.retryable ? 503 : 500
      );
    }
    return jsonResponse(
      {
        code: 'commit_outcome_unknown',
        error: 'Atomic commit outcome unknown; retry the upload (retries are idempotent).',
        retryable: true,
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

  if (rpcResult.upload_id) {
    await afterResponse(copyUploadToR2(supabaseAdmin, rpcResult.upload_id, targetPublishPath, screened.repaired_bytes));
  }

  // No coverage here: this commit has just emptied its cache, and counting again took up to ten
  // seconds of every upload. GET answers with it.
  return jsonResponse(
    {
      ...receiptBase,
      corpus_seq: rpcResult.corpus_seq,
      filename: formatSerialFilename(rpcResult.corpus_seq),
      event_id: rpcResult.event_id,
      next_generation_hint: GENERATION_TIP,
      // R12.5 replay check: cases it would refuse once enforced (r12_replay_gate.ts).
      replay: screened.summary?.replay ?? null,
    },
    201
  );
}
