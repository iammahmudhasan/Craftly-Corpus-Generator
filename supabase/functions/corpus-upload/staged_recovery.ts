/**
 * Recovery of browser uploads whose bytes reached storage but whose database
 * commit never happened (timeout, closed tab, lost network).
 *
 * The browser stores each ZIP at `<owner>/.staging_*.zip` before it commits the
 * row. When that commit fails, the bytes are the only copy left: contributors
 * delete local files after uploading. This job finds those objects, screens
 * them with the server gate, and commits them for their owner through the same
 * submit_corpus_uploads_batch RPC the browser uses. The only object it deletes
 * is a byte-identical copy of an active archive; edited copies are marked
 * `duplicate_copy` and kept, and anything failing the gate waits for an admin.
 * Design: docs/decisions/0007-durable-upload-intake.md, 0008-staging-cleanup.md
 */

export interface RecoverableObject {
  storage_path: string;
  owner_id: string;
  size_bytes: number | null;
  object_created_at: string;
  attempts: number;
}

export interface ScreenedIdentity {
  format_version: string;
  batch_id: string;
  content_sha256: string | null;
  case_raw_hashes: string[];
  summary: unknown;
}

export type RecoveryStatus = 'recovered' | 'duplicate_copy' | 'needs_attention' | 'failed';

export interface RecoveryOutcome {
  storage_path: string;
  owner_id: string;
  sha256: string | null;
  status: RecoveryStatus | 'would_recover';
  detail: string;
  corpus_seq: number | null;
  original_filename: string | null;
}

export interface SubmitRow {
  status: string;
  reason: string | null;
  upload_id: string | null;
  corpus_seq: number | null;
}

export interface StagedRecoveryAdapter {
  listRecoverable: (minAgeMinutes: number, limit: number, recheck: boolean) => Promise<RecoverableObject[]>;
  download: (path: string) => Promise<Uint8Array>;
  sha256Hex: (bytes: Uint8Array) => Promise<string>;
  findActiveBySha: (sha: string) => Promise<{ upload_id: string; corpus_seq: number | null } | null>;
  findOriginalFilename: (sha: string) => Promise<string | null>;
  /** Manifest batch_id and member-content hash, read without running the gate. */
  identify: (bytes: Uint8Array) => Promise<{ batch_id: string | null; content_sha256: string | null }>;
  /** Active upload with the same manifest batch_id or member content, if any. */
  findActiveByIdentity: (identity: {
    batch_id: string | null;
    content_sha256: string | null;
  }) => Promise<{ upload_id: string; corpus_seq: number | null; match: 'batch_id' | 'content' } | null>;
  /** Throws with the gate's message when the archive does not pass. */
  screen: (bytes: Uint8Array) => Promise<ScreenedIdentity>;
  submit: (item: Record<string, unknown>) => Promise<SubmitRow>;
  /** Deletes a staging object no row references; false when a row does or deletion failed. */
  removeUnreferenced: (path: string) => Promise<boolean>;
  finalize: (uploadId: string) => Promise<{ ok: boolean; corpus_seq: number | null; error?: string }>;
  record: (outcome: {
    storage_path: string;
    owner_id: string;
    size: number | null;
    sha256: string | null;
    status: RecoveryStatus;
    detail: string;
    upload_id: string | null;
    corpus_seq: number | null;
    object_created_at: string;
  }) => Promise<void>;
  randomUuid: () => string;
  now: () => number;
}

export interface StagedRecoveryOptions {
  dryRun: boolean;
  minAgeMinutes: number;
  limit: number;
  budgetMs: number;
  /** Also re-examine objects already marked needs_attention (admin runs only). */
  recheck: boolean;
}

export interface StagedRecoverySummary {
  ok: true;
  dry_run: boolean;
  examined: number;
  recovered: number;
  duplicate_copies: number;
  needs_attention: number;
  failed: number;
  out_of_time: boolean;
  results: RecoveryOutcome[];
}

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err ?? 'unknown error')).slice(0, 500);

export function clampRecoveryOptions(raw: {
  dry_run?: unknown;
  min_age_minutes?: unknown;
  limit?: unknown;
  recheck?: unknown;
}): StagedRecoveryOptions {
  const minAge = Number(raw.min_age_minutes ?? 20);
  const limit = Number(raw.limit ?? 10);
  return {
    dryRun: raw.dry_run === true || raw.dry_run === '1' || raw.dry_run === 'true',
    minAgeMinutes: Number.isFinite(minAge) ? Math.min(Math.max(Math.trunc(minAge), 15), 525600) : 20,
    limit: Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 1), 50) : 10,
    budgetMs: 90_000,
    recheck: raw.recheck === true || raw.recheck === '1' || raw.recheck === 'true',
  };
}

/** Recovers up to `limit` staged uploads, oldest first, within the time budget. */
export async function recoverStagedUploads(
  adapter: StagedRecoveryAdapter,
  options: StagedRecoveryOptions
): Promise<StagedRecoverySummary> {
  const started = adapter.now();
  const summary: StagedRecoverySummary = {
    ok: true,
    dry_run: options.dryRun,
    examined: 0,
    recovered: 0,
    duplicate_copies: 0,
    needs_attention: 0,
    failed: 0,
    out_of_time: false,
    results: [],
  };
  const candidates = await adapter.listRecoverable(options.minAgeMinutes, options.limit, options.recheck);
  const seenInRun = new Set<string>();

  for (const obj of candidates) {
    if (adapter.now() - started > options.budgetMs) {
      summary.out_of_time = true;
      break;
    }
    summary.examined += 1;
    const outcome = await recoverOne(adapter, obj, options.dryRun, seenInRun);
    summary.results.push(outcome);
    if (outcome.status === 'recovered' || outcome.status === 'would_recover') summary.recovered += 1;
    else if (outcome.status === 'duplicate_copy') summary.duplicate_copies += 1;
    else if (outcome.status === 'needs_attention') summary.needs_attention += 1;
    else summary.failed += 1;
  }
  return summary;
}

async function recoverOne(
  adapter: StagedRecoveryAdapter,
  obj: RecoverableObject,
  dryRun: boolean,
  seenInRun: Set<string>
): Promise<RecoveryOutcome> {
  const base = { storage_path: obj.storage_path, owner_id: obj.owner_id };
  const finish = async (
    status: RecoveryStatus,
    detail: string,
    sha: string | null,
    fileName: string | null,
    uploadId: string | null = null,
    seq: number | null = null
  ): Promise<RecoveryOutcome> => {
    if (!dryRun) {
      await adapter.record({
        ...base,
        size: obj.size_bytes,
        sha256: sha,
        status,
        detail,
        upload_id: uploadId,
        corpus_seq: seq,
        object_created_at: obj.object_created_at,
      });
    }
    return { ...base, sha256: sha, status, detail, corpus_seq: seq, original_filename: fileName };
  };

  let bytes: Uint8Array;
  let sha: string;
  try {
    bytes = await adapter.download(obj.storage_path);
    sha = await adapter.sha256Hex(bytes);
  } catch (err) {
    return finish('failed', `Download failed: ${errText(err)}`, null, null);
  }

  const fileName = await adapter.findOriginalFilename(sha).catch(() => null);
  const existing = await adapter.findActiveBySha(sha);
  if (existing) {
    // Byte-identical to an active archive: the extra copy holds nothing new, so it goes.
    const removed = !dryRun && (await adapter.removeUnreferenced(obj.storage_path).catch(() => false));
    const note = `Same file is already archive #${existing.corpus_seq ?? '?'}${removed ? '; extra copy removed' : ''}`;
    return finish('duplicate_copy', note, sha, fileName, existing.upload_id, existing.corpus_seq);
  }
  if (seenInRun.has(sha)) {
    return finish('duplicate_copy', 'Same file as another staged copy recovered in this run', sha, fileName);
  }
  seenInRun.add(sha);

  // A re-zipped or edited copy of an archive the corpus already holds is not a lost
  // upload, even if it fails today's gate: the contributor re-uploaded it.
  const identity = await adapter.identify(bytes).catch(() => ({ batch_id: null, content_sha256: null }));
  const sameContent = await adapter.findActiveByIdentity(identity).catch(() => null);
  if (sameContent) {
    const how = sameContent.match === 'batch_id' ? `same manifest batch_id ${identity.batch_id}` : 'same archive contents';
    return finish('duplicate_copy', `Already archive #${sameContent.corpus_seq ?? '?'} (${how})`, sha, fileName, sameContent.upload_id, sameContent.corpus_seq);
  }

  let screened: ScreenedIdentity;
  try {
    screened = await adapter.screen(bytes);
  } catch (err) {
    return finish('needs_attention', `Does not pass the current upload gate: ${errText(err)}`, sha, fileName);
  }

  if (dryRun) {
    return { ...base, sha256: sha, status: 'would_recover', detail: `Passes the gate (batch ${screened.batch_id})`, corpus_seq: null, original_filename: fileName };
  }

  let row: SubmitRow;
  try {
    row = await adapter.submit({
      id: obj.storage_path,
      batch_id: adapter.randomUuid(),
      uploaded_by: obj.owner_id,
      original_filename: fileName ?? 'recovered-upload.zip',
      storage_path: obj.storage_path,
      file_size_bytes: bytes.byteLength,
      sha256: sha,
      content_sha256: screened.content_sha256,
      v21_batch_id: screened.batch_id,
      case_raw_hashes: screened.case_raw_hashes,
      mime_type: 'application/zip',
      format_version: screened.format_version,
      r12_summary: screened.summary ?? null,
    });
  } catch (err) {
    // The commit may or may not have happened; the next run sees a referenced path or retries.
    seenInRun.delete(sha);
    return finish('failed', `Commit failed: ${errText(err)}`, sha, fileName);
  }

  if (row.status === 'skipped_duplicate') {
    return finish('duplicate_copy', row.reason || 'Already in the corpus', sha, fileName);
  }
  if (row.status !== 'uploaded' || !row.upload_id) {
    return finish('needs_attention', row.reason || `Commit returned ${row.status}`, sha, fileName);
  }

  const fin = await adapter.finalize(row.upload_id).catch((err) => ({ ok: false, corpus_seq: row.corpus_seq, error: errText(err) }));
  const seq = fin.corpus_seq ?? row.corpus_seq;
  const note = fin.ok
    ? `Recovered as archive #${seq}`
    : `Recovered as archive #${seq}; rename to its serial file name is pending (${fin.error ?? 'unknown'})`;
  return finish('recovered', note, sha, fileName, row.upload_id, seq);
}
