import { caseShapeRefusal } from './case_shapes.ts';
import { createSupabaseCliKeysAdapter } from './cli_keys_adapter.ts';
import { copyOwnedCliKey, createAdminCliKey, deleteOwnedCliKey, revokeOwnedCliKey } from './cli_keys_handler.ts';
import { auditStorageAndIndexReadOnly } from './index_reconcile_slice.ts';
import { screenR12Archive } from './r12_worker.ts';
import { type RouteContext } from './route_context.ts';
import { handleCliCommitSignedUpload, handleCliPrepareSignedUpload, type SignedCliUploadAdapter } from './signed_cli_upload.ts';
import { assessDiversityAgainstIndex, type ExistingCaseIndexRecord, sha256Hex } from './static_worker.ts';
import { loadCoverageContext } from './storage_inventory.ts';
import { captureServerUploadFailure } from './upload_diagnostics.ts';
import { uploadCapacityRefusal } from './upload_capacity.ts';
import { isBackpressure } from './upload_failure_net.ts';
import { classifyCommitError, jsonResponse, rpcWithBusyRetry } from './upload_http.ts';

export async function handleCliKeysCreate(ctx: RouteContext): Promise<Response> {
  const { req, caller, supabaseAdmin, serviceRoleKey } = ctx;
  if (caller.authMethod !== 'jwt') {
    return jsonResponse(
      { error: 'Forbidden: CLI keys are created from a signed-in website session.' },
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
    scope: bodyParams.scope,
    secretSeed,
  });
  return jsonResponse(res.body, res.httpStatus);
}

export async function handleCliKeysLifecycle(ctx: RouteContext): Promise<Response> {
  const { req, url, action, caller, supabaseAdmin, serviceRoleKey } = ctx;
  if (action !== 'cli_keys_delete' && req.method !== 'POST') {
    return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
  }
  if (caller.authMethod !== 'jwt') {
    return jsonResponse(
      { error: 'Forbidden: CLI keys are managed from a signed-in website session.' },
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

export async function handleCliSignedUpload(ctx: RouteContext): Promise<Response> {
  const { req, action, caller, supabaseAdmin } = ctx;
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
    shapeRefusal: (summary) => caseShapeRefusal(supabaseAdmin, summary, caller.userId),
    // The legacy V21 index (view_json, role targets) is no longer loaded: it held only
    // archives up to 2026-12-10 and did not fit in edge memory. Exact duplicates are
    // checked against corpus_case_hashes (findDuplicateUpload and the insert trigger);
    // assessDiversity still compares the cases of the upload with each other.
    async loadDiversityContext() {
      return { existingCases: [] as ExistingCaseIndexRecord[], existingRoles: [] };
    },
    assessDiversity: (screened, existingCases, existingRoles, callerId, allowMatch) =>
      assessDiversityAgainstIndex(screened, existingCases, existingRoles, callerId, allowMatch),
    async commitScreenedBatch(payload) {
      const { data, error } = await rpcWithBusyRetry(async () => await supabaseAdmin.rpc('commit_screened_corpus_batch', { p_payload: payload }));
      if (error || !data) {
        const kind = classifyCommitError(error);
        if (!kind.definite) return { ok: false, ambiguous: true, http_status: 503, code: 'commit_outcome_unknown', message: error?.message };
        return {
          ok: false,
          ambiguous: false,
          http_status: kind.retryable ? 503 : 500,
          code: kind.retryable ? 'commit_busy' : 'atomic_commit_failed',
          message: `The database refused the commit and nothing was stored: ${error?.message || 'unknown error'}`,
        };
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
  if (action === 'cli_prepare_signed_upload') {
    // Backpressure before a signed upload URL is issued (upload_capacity.ts).
    const busy = await uploadCapacityRefusal(supabaseAdmin, caller.userId, caller.isAdmin);
    if (busy) return busy;
  }
  const allowMatchIds = caller.isAdmin && req.headers.get('X-Allow-Match-Ids') !== 'false';
  const result = action === 'cli_prepare_signed_upload'
    ? await handleCliPrepareSignedUpload(signedAdapter, caller, bodyParams)
    : await handleCliCommitSignedUpload(signedAdapter, caller, bodyParams, allowMatchIds);
  if (result.httpStatus >= 400) {
    const errCode = typeof result.body?.code === 'string' ? result.body.code : 'signed_upload_failed';
    if (errCode !== 'duplicate' && !isBackpressure(result.httpStatus, result.body)) {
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
        diagnostics: {
          kind: Array.isArray(result.body?.defects) && result.body.defects.length > 0 ? 'content' : 'system',
          action,
          http_status: result.httpStatus,
          defects: result.body?.defects ?? [],
        },
      });
    }
  }
  return jsonResponse(result.body, result.httpStatus);
}
