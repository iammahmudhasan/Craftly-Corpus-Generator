import type {
  ExistingCaseIndexRecord,
} from './static_worker.ts';
import type {
  R12Summary,
  ScreenedR12Archive,
} from './r12_worker.ts';
import { publicSummary, TEMPLATED_CODE, TEMPLATED_NEXT_ACTION } from './case_shapes.ts';
import { ownBatchKey, SAFE_BATCH_ID_REGEX } from './upload_http.ts';
import { corpusSizeError, MAX_CORPUS_ZIP_BYTES } from './upload_size.ts';

export const MAX_SIGNED_CLI_UPLOAD_BYTES = 209_715_200; // 200 MB Downstream r12.1-zip/1 limit
export const MAX_SERVER_SCREEN_SIGNED_BYTES = 26_214_400; // 25 MB in-isolate full screen cap

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;
const PENDING_PATH_REGEX = /^pending\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.zip$/i;

export interface SignedCliUploadAdapter {
  isIndexReady: () => Promise<boolean>;
  findIndexedBatch: (batchId: string, sourceSha: string) => Promise<{
    batch_id: string;
    source_sha256: string;
    projection_hash: string | null;
    receipt: Record<string, unknown> | null;
    published_corpus_seq: number | null;
  } | null>;
  findDuplicateUpload: (params: {
    sourceSha: string;
    contentSha?: string | null;
    caseRawHashes?: string[];
  }) => Promise<string | null>;
  createSignedUploadUrl: (pendingPath: string) => Promise<{ signedUrl: string; token: string }>;
  statPendingObject: (pendingPath: string) => Promise<{ exists: boolean; sizeBytes: number | null }>;
  downloadPendingBytes: (pendingPath: string) => Promise<Uint8Array<ArrayBuffer>>;
  moveObject: (fromPath: string, toPath: string) => Promise<{ ok: boolean; error?: string }>;
  removeObject: (path: string) => Promise<void>;
  sha256HexBytes: (data: Uint8Array<ArrayBuffer>) => Promise<string>;
  /** Refusal text when too many cases repeat the wording of others (ADR 0019), else null. */
  shapeRefusal?: (summary: R12Summary) => Promise<string | null>;
  screenR12Bytes: (rawBytes: Uint8Array<ArrayBuffer>, maxBytes: number) => Promise<ScreenedR12Archive>;
  loadDiversityContext: () => Promise<{
    existingCases: ExistingCaseIndexRecord[];
    existingRoles: { input_sha256: string; target_sha256: string; batch_id: string }[];
  }>;
  assessDiversity: (
    screened: ScreenedR12Archive,
    existingCases: ExistingCaseIndexRecord[],
    existingRoles: { input_sha256: string; target_sha256: string; batch_id: string }[],
    callerId: string,
    allowMatchIds: boolean
  ) => {
    decision: 'PASS' | 'REVIEW' | 'REJECT';
    exactMatches: { submitted_case_id: string }[];
    nearMatches: unknown[];
    roleConflicts: unknown[];
  };
  commitScreenedBatch: (payload: Record<string, unknown>) => Promise<{
    ok: boolean;
    /** True when the RPC errored in transit, so the commit may or may not have happened. */
    ambiguous?: boolean;
    idempotent?: boolean;
    http_status?: number;
    code?: string;
    message?: string;
    upload_id?: string;
    corpus_seq?: number;
    storage_path?: string;
    target_storage_path?: string;
    event_id?: string;
    receipt?: Record<string, unknown>;
  }>;
  updateSerialStoragePath: (
    uploadId: string,
    newStoragePath: string,
    expectedOldPath: string
  ) => Promise<{ ok: boolean; error?: string }>;
  rollbackCommit: (batchId: string, uploadId: string) => Promise<void>;
  loadCoverage: () => Promise<Record<string, unknown>>;
  randomUuid: () => string;
}

export interface SignedUploadResult {
  httpStatus: number;
  body: Record<string, unknown>;
}

function sanitizeZipFilename(raw: unknown): string {
  const name = typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 180) : 'corpus.zip';
  return name.toLowerCase().endsWith('.zip') ? name : `${name}.zip`;
}

function formatSerialFilename(seq: number | null | undefined): string | null {
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq <= 0) return null;
  return `corpus_${String(seq).padStart(6, '0')}.zip`;
}

export async function handleCliPrepareSignedUpload(
  adapter: SignedCliUploadAdapter,
  caller: { userId: string; isAdmin: boolean; uploadOnly?: boolean },
  body: Record<string, unknown>
): Promise<SignedUploadResult> {
  if (!caller.isAdmin && !caller.uploadOnly) {
    return { httpStatus: 403, body: { error: 'Forbidden: CLI signed uploads require an admin account or a CLI upload key.' } };
  }

  const originalFilename = sanitizeZipFilename(body.original_filename ?? body.filename);
  const fileSizeBytes = Number(body.file_size_bytes);
  const batchId = typeof body.batch_id === 'string' ? body.batch_id.trim() : '';
  const sourceSha = typeof body.source_sha256 === 'string' ? body.source_sha256.trim().toLowerCase() : '';
  const contentSha = typeof body.content_sha256 === 'string' ? body.content_sha256.trim().toLowerCase() : null;
  const caseRawHashes = Array.isArray(body.case_raw_hashes)
    ? body.case_raw_hashes.filter((h): h is string => typeof h === 'string' && SHA256_HEX_REGEX.test(h.trim().toLowerCase())).map((h) => h.trim().toLowerCase())
    : [];

  if (!Number.isFinite(fileSizeBytes) || fileSizeBytes <= 0 || fileSizeBytes > MAX_SIGNED_CLI_UPLOAD_BYTES) {
    return {
      httpStatus: 413,
      body: { code: 'upload_too_large', error: `Signed CLI upload size must be between 1 and ${MAX_SIGNED_CLI_UPLOAD_BYTES} bytes (200 MB).` },
    };
  }
  // Everyone keeps the 200 KB minimum; only an admin key may send more than 800 KB (ADR 0017).
  const sizeError = corpusSizeError(fileSizeBytes, caller.isAdmin ? MAX_SIGNED_CLI_UPLOAD_BYTES : MAX_CORPUS_ZIP_BYTES);
  if (sizeError) return sizeError;
  if (!SAFE_BATCH_ID_REGEX.test(batchId) || !SHA256_HEX_REGEX.test(sourceSha)) {
    return {
      httpStatus: 400,
      body: { code: 'invalid_metadata', error: 'batch_id and 64-char hex source_sha256 are required.' },
    };
  }

  const ready = await adapter.isIndexReady();
  if (!ready) {
    return {
      httpStatus: 503,
      body: { code: 'index_incomplete', error: 'Publication withheld while corpus index scan is partial or stale.' },
    };
  }

  // Another batch with the same batch_id is not this one (ADR 0060); the same file is.
  const existingBatch = await adapter.findIndexedBatch(batchId, sourceSha);
  if (existingBatch?.source_sha256 === sourceSha) {
    if ([batchId, ownBatchKey(batchId, sourceSha)].includes(existingBatch.batch_id)) {
      return {
        httpStatus: 200,
        body: {
          ...(existingBatch.receipt || {}),
          code: 'already_indexed',
          idempotent: true,
          corpus_seq: existingBatch.published_corpus_seq,
          filename: formatSerialFilename(existingBatch.published_corpus_seq),
        },
      };
    }
    return {
      httpStatus: 409,
      body: { code: 'identity_conflict', error: 'Batch ID or SHA-256 conflicts with a previously registered archive.' },
    };
  }

  const dupReason = await adapter.findDuplicateUpload({ sourceSha, contentSha, caseRawHashes });
  if (dupReason) {
    return { httpStatus: 409, body: { code: 'skipped_duplicate', error: dupReason } };
  }

  const pendingPath = `pending/${caller.userId}/${adapter.randomUuid()}.zip`;
  const signed = await adapter.createSignedUploadUrl(pendingPath);
  return {
    httpStatus: 200,
    body: {
      ok: true,
      pending_path: pendingPath,
      signed_url: signed.signedUrl,
      token: signed.token,
      original_filename: originalFilename,
      max_bytes: MAX_SIGNED_CLI_UPLOAD_BYTES,
      max_server_screen_bytes: MAX_SERVER_SCREEN_SIGNED_BYTES,
    },
  };
}

export async function handleCliCommitSignedUpload(
  adapter: SignedCliUploadAdapter,
  caller: { userId: string; isAdmin: boolean; uploadOnly?: boolean },
  body: Record<string, unknown>,
  allowMatchIds: boolean
): Promise<SignedUploadResult> {
  if (!caller.isAdmin && !caller.uploadOnly) {
    return { httpStatus: 403, body: { error: 'Forbidden: CLI signed upload commit requires an admin account or a CLI upload key.' } };
  }

  const pendingPath = typeof body.pending_path === 'string' ? body.pending_path.trim() : '';
  const expectedPrefix = `pending/${caller.userId}/`;
  if (!pendingPath.startsWith(expectedPrefix) || !PENDING_PATH_REGEX.test(pendingPath) || pendingPath.includes('..')) {
    return { httpStatus: 400, body: { code: 'invalid_pending_path', error: 'Invalid pending storage path.' } };
  }

  const stat = await adapter.statPendingObject(pendingPath);
  if (stat.exists && stat.sizeBytes !== null && stat.sizeBytes > 0) {
    // The signed URL does not bind the size: an object outside the range this caller may send
    // is removed, never committed (an upload key cannot skip the server screen).
    const sizeError = corpusSizeError(stat.sizeBytes, caller.isAdmin ? MAX_SIGNED_CLI_UPLOAD_BYTES : MAX_CORPUS_ZIP_BYTES);
    if (sizeError) {
      await adapter.removeObject(pendingPath);
      return sizeError;
    }
  }
  if (!stat.exists || stat.sizeBytes === null || stat.sizeBytes <= 0) {
    return {
      httpStatus: 404,
      body: { code: 'pending_object_missing', error: 'Uploaded ZIP object not found in pending storage.' },
    };
  }

  const originalFilename = sanitizeZipFilename(body.original_filename ?? body.filename);
  const datasetName = (typeof body.dataset_name === 'string' ? body.dataset_name.trim() : '').slice(0, 80) || 'default-corpus';
  const modelVersion = (typeof body.model_version === 'string' ? body.model_version.trim() : '').slice(0, 40) || 'v1.0';
  const meta = (body.screened_metadata && typeof body.screened_metadata === 'object' ? body.screened_metadata : {}) as Record<string, unknown>;
  const claimedSha = typeof (body.source_sha256 ?? meta.source_sha256) === 'string'
    ? String(body.source_sha256 ?? meta.source_sha256).trim().toLowerCase()
    : '';

  let screened: ScreenedR12Archive;
  const serverScreened = stat.sizeBytes <= MAX_SERVER_SCREEN_SIGNED_BYTES;

  if (serverScreened) {
    const rawBytes = await adapter.downloadPendingBytes(pendingPath);
    const actualSha = await adapter.sha256HexBytes(rawBytes);
    if (claimedSha && actualSha !== claimedSha) {
      await adapter.removeObject(pendingPath);
      return { httpStatus: 422, body: { code: 'sha256_mismatch', error: 'Stored object SHA-256 does not match declared source_sha256.' } };
    }
    try {
      screened = await adapter.screenR12Bytes(rawBytes, MAX_SERVER_SCREEN_SIGNED_BYTES);
    } catch (err) {
      await adapter.removeObject(pendingPath);
      return {
        httpStatus: 422,
        body: { code: 'invalid_archive', error: err instanceof Error ? err.message : 'Invalid r12.1-zip/1 archive' },
      };
    }
  } else {
    // > 25 MB up to 200 MB: locally verified via static-suite/r12_validator.py + admin CLI key.
    // Checked again here: the size check above already refused this for non-admins.
    if (!caller.isAdmin) {
      await adapter.removeObject(pendingPath);
      return { httpStatus: 403, body: { code: 'admin_required', error: 'Archives over 25 MB need an admin key.' } };
    }
    const batchId = typeof meta.batch_id === 'string' ? meta.batch_id.trim() : '';
    const projHash = typeof meta.projection_hash === 'string' ? meta.projection_hash.trim().toLowerCase() : '';
    const contentSha = typeof meta.content_sha256 === 'string' ? meta.content_sha256.trim().toLowerCase() : null;
    const summary = meta.r12_summary as R12Summary | undefined;
    const casesList = Array.isArray(meta.cases) ? (meta.cases as ScreenedR12Archive['cases']) : [];
    const caseRawHashes = Array.isArray(meta.case_raw_hashes)
      ? meta.case_raw_hashes.filter((h): h is string => typeof h === 'string' && SHA256_HEX_REGEX.test(h))
      : casesList.map((c) => c.raw_sha256).filter((h) => typeof h === 'string' && SHA256_HEX_REGEX.test(h));

    if (
      meta.format_version !== 'r12.1-zip/1' ||
      !SAFE_BATCH_ID_REGEX.test(batchId) ||
      !SHA256_HEX_REGEX.test(claimedSha) ||
      !SHA256_HEX_REGEX.test(projHash) ||
      !summary ||
      typeof summary !== 'object' ||
      casesList.length < 10 ||
      casesList.length > 100
    ) {
      await adapter.removeObject(pendingPath);
      return {
        httpStatus: 422,
        body: { code: 'invalid_screened_metadata', error: 'Large (>25 MB) CLI signed commit requires complete r12_validator.py screened_metadata.' },
      };
    }
    screened = {
      format_version: 'r12.1-zip/1',
      batch_id: batchId,
      source_sha256: claimedSha,
      candidate_sha256: claimedSha,
      repaired_bytes: new Uint8Array(0),
      projection_hash: projHash,
      case_count: casesList.length,
      role_row_count: 0,
      cases: casesList,
      role_pairs: [],
      events: [],
      defects: [],
      content_sha256: contentSha,
      case_raw_hashes: Array.from(new Set(caseRawHashes)),
      summary,
    };
  }

  const existingBatch = await adapter.findIndexedBatch(screened.batch_id, screened.source_sha256);
  const ownKey = ownBatchKey(screened.batch_id, screened.source_sha256);
  if (existingBatch?.source_sha256 === screened.source_sha256) {
    await adapter.removeObject(pendingPath);
    if ([screened.batch_id, ownKey].includes(existingBatch.batch_id)) {
      return {
        httpStatus: 200,
        body: {
          ...(existingBatch.receipt || {}),
          code: 'already_indexed',
          idempotent: true,
          corpus_seq: existingBatch.published_corpus_seq,
          filename: formatSerialFilename(existingBatch.published_corpus_seq),
        },
      };
    }
    return { httpStatus: 409, body: { code: 'identity_conflict', error: 'Batch identity conflict.' } };
  }
  if (existingBatch) screened.batch_id = ownKey;

  // Re-check against live uploads with the screened (authoritative) hashes before commit.
  const commitDup = await adapter.findDuplicateUpload({
    sourceSha: screened.source_sha256,
    contentSha: screened.content_sha256 ?? null,
    caseRawHashes: screened.cases.map((c) => c.raw_sha256).filter((h) => typeof h === 'string' && h.length > 0),
  });
  if (commitDup) {
    await adapter.removeObject(pendingPath);
    return { httpStatus: 409, body: { code: 'skipped_duplicate', error: commitDup } };
  }

  const templated = (await adapter.shapeRefusal?.(screened.summary)) ?? null;
  if (templated) {
    await adapter.removeObject(pendingPath);
    return { httpStatus: 422, body: { code: TEMPLATED_CODE, error: templated, batch_id: screened.batch_id, next_action: TEMPLATED_NEXT_ACTION } };
  }

  const { existingCases, existingRoles } = await adapter.loadDiversityContext();
  const diversity = adapter.assessDiversity(screened, existingCases, existingRoles, caller.userId, allowMatchIds);
  if (diversity.decision !== 'PASS') {
    await adapter.removeObject(pendingPath);
    return {
      httpStatus: diversity.decision === 'REJECT' ? 409 : 422,
      body: {
        code: diversity.decision === 'REJECT' ? 'repeated_workflow' : 'similar_workflow',
        decision: diversity.decision,
        batch_id: screened.batch_id,
        affected_cases: diversity.exactMatches.map((m) => m.submitted_case_id),
      },
    };
  }

  const uploadBatchUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(screened.batch_id)
    ? screened.batch_id
    : adapter.randomUuid();

  const receiptBase = {
    code: 'screened_candidate',
    decision: 'PASS',
    format_version: 'r12.1-zip/1',
    message: `Passed screening via signed CLI upload (${serverScreened ? 'server-verified' : 'local-r12-validator'}).`,
    batch_id: screened.batch_id,
    source_sha256: screened.source_sha256,
    candidate_sha256: screened.candidate_sha256,
    case_count: screened.case_count,
    r12_summary: publicSummary(screened.summary),
    signed_cli_upload: true,
    server_screened: serverScreened,
  };

  const rpcResult = await adapter.commitScreenedBatch({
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
    storage_path: pendingPath,
    stage_first: true,
    original_storage_path: null,
    candidate_storage_path: null,
    file_size_bytes: stat.sizeBytes,
    format_version: 'r12.1-zip/1',
    r12_summary: screened.summary,
    case_count: screened.case_count,
    role_row_count: 0,
    events: screened.events,
    cases: screened.cases,
    role_pairs: [],
    receipt: receiptBase,
  });

  if (!rpcResult.ok) {
    // On an ambiguous transport error a committed row may already point at pendingPath;
    // keep it and let orphan pruning remove it later if it is unreferenced.
    if (!rpcResult.ambiguous) await adapter.removeObject(pendingPath);
    return {
      httpStatus: rpcResult.http_status || 409,
      body: { code: rpcResult.code || 'commit_rejected', error: rpcResult.message || 'Duplicate or invalid batch.' },
    };
  }

  if (rpcResult.idempotent) {
    await adapter.removeObject(pendingPath);
    return {
      httpStatus: 200,
      body: {
        ...(rpcResult.receipt || {}),
        code: 'already_indexed',
        idempotent: true,
        corpus_seq: rpcResult.corpus_seq,
        filename: formatSerialFilename(rpcResult.corpus_seq),
      },
    };
  }

  const targetPublishPath =
    typeof rpcResult.target_storage_path === 'string' && rpcResult.target_storage_path.trim()
      ? rpcResult.target_storage_path.trim()
      : `${caller.userId}/corpus_${String(rpcResult.corpus_seq).padStart(6, '0')}.zip`;

  const moved = pendingPath === targetPublishPath
    ? { ok: true }
    : await adapter.moveObject(pendingPath, targetPublishPath);
  if (!moved.ok) {
    if (rpcResult.upload_id) {
      await adapter.rollbackCommit(screened.batch_id, rpcResult.upload_id);
    }
    await adapter.removeObject(pendingPath);
    return {
      httpStatus: 503,
      body: { code: 'publish_interrupted', error: `Storage move failed (${moved.error || 'unknown'}); retry upload.` },
    };
  }

  if (rpcResult.upload_id && pendingPath !== targetPublishPath) {
    const dbPathRes = await adapter.updateSerialStoragePath(rpcResult.upload_id, targetPublishPath, pendingPath);
    if (!dbPathRes.ok) {
      await adapter.moveObject(targetPublishPath, pendingPath).catch(() => null);
      await adapter.rollbackCommit(screened.batch_id, rpcResult.upload_id);
      await adapter.removeObject(pendingPath);
      return {
        httpStatus: 503,
        body: { code: 'publish_interrupted', error: dbPathRes.error || 'Failed persisting canonical storage path; retry upload.' },
      };
    }
  }

  const coverage = await adapter.loadCoverage();
  return {
    httpStatus: 201,
    body: {
      ...receiptBase,
      corpus_seq: rpcResult.corpus_seq,
      filename: formatSerialFilename(rpcResult.corpus_seq),
      file_size_bytes: stat.sizeBytes,
      event_id: rpcResult.event_id,
      coverage,
    },
  };
}
