export interface SerialStorageTargetRow {
  id: string;
  batch_id: string;
  uploaded_by: string;
  corpus_seq: number | null;
  original_filename: string;
  storage_path: string;
  status: string;
  is_trashed?: boolean;
  file_size_bytes?: number | null;
}

export interface SerialStorageAdapter {
  fetchUploadById: (uploadId: string) => Promise<SerialStorageTargetRow | null>;
  moveStorageObject: (
    fromPath: string,
    toPath: string
  ) => Promise<{ ok: boolean; alreadyExists?: boolean; error?: string }>;
  storageObjectExists: (path: string) => Promise<boolean>;
  storageObjectSize?: (path: string) => Promise<number | null>;
  updateStoragePathInDb: (
    uploadId: string,
    newStoragePath: string,
    expectedOldPath: string
  ) => Promise<{ ok: boolean; error?: string }>;
}

export interface FinalizeSerialStorageResult {
  ok: boolean;
  skipped?: boolean;
  alreadyCanonical?: boolean;
  parked?: boolean;
  reason?: string;
  id: string;
  corpus_seq: number | null;
  filename: string | null;
  previous_storage_path?: string;
  storage_path?: string;
  auto_aligned?: number;
  indexed?: boolean;
  error?: string;
}

export interface BatchStorageAlignmentResult {
  ok: boolean;
  dry_run: boolean;
  processed: number;
  renamed: number;
  skipped: number;
  parked: number;
  failed: number;
  results: FinalizeSerialStorageResult[];
}

export function formatCanonicalSerialFilename(seq: number | null | undefined): string | null {
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq <= 0) {
    return null;
  }
  return `corpus_${String(seq).padStart(6, '0')}.zip`;
}

export function buildCanonicalSerialStoragePath(
  uploadedBy: string | null | undefined,
  corpusSeq: number | null | undefined
): string | null {
  if (!uploadedBy || typeof uploadedBy !== 'string') return null;
  const trimmedOwner = uploadedBy.trim();
  if (!trimmedOwner || trimmedOwner.includes('/') || trimmedOwner.includes('..')) {
    return null;
  }
  const filename = formatCanonicalSerialFilename(corpusSeq);
  if (!filename) return null;
  return `${trimmedOwner}/${filename}`;
}

export function buildTempCompactStoragePath(
  uploadedBy: string | null | undefined,
  batchId: string | null | undefined
): string | null {
  if (!uploadedBy || !batchId) return null;
  const owner = uploadedBy.trim();
  const batch = batchId.trim();
  if (!owner || !batch || owner.includes('/') || owner.includes('..') || batch.includes('/') || batch.includes('..')) {
    return null;
  }
  return `${owner}/.compact_${batch}.zip`;
}

export function buildTrashedStoragePath(
  uploadedBy: string | null | undefined,
  batchId: string | null | undefined
): string | null {
  if (!uploadedBy || !batchId) return null;
  const owner = uploadedBy.trim();
  const batch = batchId.trim();
  if (!owner || !batch || owner.includes('/') || owner.includes('..') || batch.includes('/') || batch.includes('..')) {
    return null;
  }
  return `${owner}/.trashed_${batch}.zip`;
}

export function isCanonicalSerialStoragePath(
  storagePath: string | null | undefined,
  uploadedBy: string | null | undefined,
  corpusSeq: number | null | undefined
): boolean {
  const expected = buildCanonicalSerialStoragePath(uploadedBy, corpusSeq);
  if (!expected || !storagePath) return false;
  return storagePath === expected;
}

async function moveObjectAndCommitDb(
  adapter: SerialStorageAdapter,
  row: Pick<SerialStorageTargetRow, 'id' | 'storage_path' | 'file_size_bytes'>,
  targetPath: string
): Promise<{ ok: boolean; alreadyExists?: boolean; error?: string }> {
  if (row.storage_path === targetPath) {
    return { ok: true };
  }
  if (
    typeof adapter.storageObjectSize === 'function' &&
    typeof row.file_size_bytes === 'number' &&
    row.file_size_bytes > 0
  ) {
    const srcSize = await adapter.storageObjectSize(row.storage_path).catch(() => null);
    if (srcSize !== null && srcSize !== row.file_size_bytes) {
      return {
        ok: false,
        error: `Source blob size mismatch (${srcSize} != ${row.file_size_bytes}) at ${row.storage_path}; swap repair required.`,
      };
    }
  }
  const moveRes = await adapter.moveStorageObject(row.storage_path, targetPath);
  if (!moveRes.ok) {
    return moveRes;
  }
  const dbRes = await adapter.updateStoragePathInDb(row.id, targetPath, row.storage_path);
  if (!dbRes.ok) {
    await adapter.moveStorageObject(targetPath, row.storage_path).catch(() => {});
    return { ok: false, error: dbRes.error || 'Failed updating DB storage_path after storage move.' };
  }
  return { ok: true };
}

/**
 * Parks objects being moved to Trash at `<uploaded_by>/.trashed_<batch_id>.zip` so
 * canonical serial slots (`corpus_XXXXXX.zip`) are immediately freed for compaction,
 * while preserving the archive object intact in Storage for restore/download.
 */
export async function parkTrashedStorageObjects(
  adapter: SerialStorageAdapter,
  rows: SerialStorageTargetRow[]
): Promise<{ parkedCount: number; errors: { id: string; error: string }[] }> {
  let parkedCount = 0;
  const errors: { id: string; error: string }[] = [];
  const CONCURRENCY = Math.min(8, Math.max(rows.length, 1));
  let cursor = 0;

  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (cursor < rows.length) {
        const row = rows[cursor++];
        if (!row) continue;
        const trashedPath = buildTrashedStoragePath(row.uploaded_by, row.batch_id);
        if (!trashedPath || row.storage_path === trashedPath) continue;

        const moveRes = await moveObjectAndCommitDb(adapter, row, trashedPath);
        if (moveRes.ok) {
          parkedCount += 1;
        } else if (moveRes.alreadyExists && (await adapter.storageObjectExists(trashedPath))) {
          const dbRes = await adapter.updateStoragePathInDb(row.id, trashedPath, row.storage_path);
          if (dbRes.ok) {
            parkedCount += 1;
          } else {
            errors.push({ id: row.id, error: dbRes.error || 'Failed updating trashed path in DB.' });
          }
        } else {
          // If object is already missing in storage, let trash metadata proceed safely
          const errMsg = moveRes.error || 'Failed parking trashed object';
          if (!/not\s*found|no\s*such|404/i.test(errMsg)) {
            errors.push({ id: row.id, error: errMsg });
          }
        }
      }
    })
  );

  return { parkedCount, errors };
}

/**
 * Safely moves a published corpus archive object to its canonical serial storage path
 * (`<uploaded_by>/corpus_XXXXXX.zip`) and updates DB references atomically, rolling back
 * the Storage move if the DB update fails.
 */
export async function finalizeSerialStorageObject(
  adapter: SerialStorageAdapter,
  uploadId: string,
  options: { dryRun?: boolean } = {}
): Promise<FinalizeSerialStorageResult> {
  const row = await adapter.fetchUploadById(uploadId);
  if (!row) {
    return {
      ok: false,
      id: uploadId,
      corpus_seq: null,
      filename: null,
      error: 'Upload record not found.',
    };
  }

  const serialFilename = formatCanonicalSerialFilename(row.corpus_seq);
  const canonicalPath = buildCanonicalSerialStoragePath(row.uploaded_by, row.corpus_seq);

  if (row.status === 'failed' || row.is_trashed || !canonicalPath || !serialFilename) {
    return {
      ok: true,
      skipped: true,
      reason: row.status === 'failed' ? 'failed_upload' : row.is_trashed ? 'trashed_upload' : 'missing_serial',
      id: row.id,
      corpus_seq: row.corpus_seq,
      filename: serialFilename,
      storage_path: row.storage_path,
    };
  }

  if (row.storage_path === canonicalPath) {
    return {
      ok: true,
      alreadyCanonical: true,
      id: row.id,
      corpus_seq: row.corpus_seq,
      filename: serialFilename,
      storage_path: canonicalPath,
    };
  }

  if (options.dryRun) {
    return {
      ok: true,
      id: row.id,
      corpus_seq: row.corpus_seq,
      filename: serialFilename,
      previous_storage_path: row.storage_path,
      storage_path: canonicalPath,
    };
  }

  const res = await moveObjectAndCommitDb(adapter, row, canonicalPath);
  if (!res.ok) {
    return {
      ok: false,
      id: row.id,
      corpus_seq: row.corpus_seq,
      filename: serialFilename,
      previous_storage_path: row.storage_path,
      error: res.error || 'Failed to move storage object to canonical serial filename.',
    };
  }

  return {
    ok: true,
    id: row.id,
    corpus_seq: row.corpus_seq,
    filename: serialFilename,
    previous_storage_path: row.storage_path,
    storage_path: canonicalPath,
  };
}

/**
 * Collision-free two-phase storage alignment for a batch of drifted rows:
 * - Phase 1: Try moving each row directly to its canonical `<uploaded_by>/corpus_XXXXXX.zip`.
 *   If another shifted row currently occupies that key (`409 AlreadyExists`), park it safely
 *   to `<uploaded_by>/.compact_<batch_id>.zip` and commit that valid path in DB so downloads never 404.
 * - Phase 2: Re-attempt moving all parked rows into their now-vacated canonical keys.
 */
export async function realignNonCanonicalStorageBatch(
  adapter: SerialStorageAdapter,
  rows: SerialStorageTargetRow[],
  options: { dryRun?: boolean; concurrency?: number } = {}
): Promise<BatchStorageAlignmentResult> {
  const dryRun = Boolean(options.dryRun);
  const results = new Array<FinalizeSerialStorageResult>(rows.length);

  if (dryRun) {
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const filename = formatCanonicalSerialFilename(row.corpus_seq);
      const canonicalPath = buildCanonicalSerialStoragePath(row.uploaded_by, row.corpus_seq);
      if (!canonicalPath || !filename || row.status === 'failed' || row.is_trashed) {
        results[i] = {
          ok: true,
          skipped: true,
          id: row.id,
          corpus_seq: row.corpus_seq,
          filename,
          storage_path: row.storage_path,
        };
      } else if (row.storage_path === canonicalPath) {
        results[i] = {
          ok: true,
          alreadyCanonical: true,
          id: row.id,
          corpus_seq: row.corpus_seq,
          filename,
          storage_path: canonicalPath,
        };
      } else {
        results[i] = {
          ok: true,
          id: row.id,
          corpus_seq: row.corpus_seq,
          filename,
          previous_storage_path: row.storage_path,
          storage_path: canonicalPath,
        };
      }
    }
    const renamed = results.filter((r) => r.ok && !r.skipped && !r.alreadyCanonical).length;
    const skipped = results.filter((r) => r.ok && (r.skipped || r.alreadyCanonical)).length;
    return {
      ok: true,
      dry_run: true,
      processed: rows.length,
      renamed,
      skipped,
      parked: 0,
      failed: 0,
      results,
    };
  }

  const parkedItems: { index: number; row: SerialStorageTargetRow; parkPath: string; targetPath: string }[] = [];
  const orderedIndices = rows
    .map((row, index) => ({ index, seq: row.corpus_seq ?? Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => a.seq - b.seq)
    .map((entry) => entry.index);
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 1, rows.length || 1));

  // Process ascending by corpus_seq so freed lower slots are available without unnecessary `.compact_` parking
  let cursor = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (cursor < orderedIndices.length) {
        const idx = orderedIndices[cursor++];
        const row = rows[idx];
        if (!row) continue;

        const filename = formatCanonicalSerialFilename(row.corpus_seq);
        const canonicalPath = buildCanonicalSerialStoragePath(row.uploaded_by, row.corpus_seq);
        if (row.status === 'failed' || row.is_trashed || !canonicalPath || !filename) {
          results[idx] = {
            ok: true,
            skipped: true,
            id: row.id,
            corpus_seq: row.corpus_seq,
            filename,
            storage_path: row.storage_path,
          };
          continue;
        }
        if (row.storage_path === canonicalPath) {
          results[idx] = {
            ok: true,
            alreadyCanonical: true,
            id: row.id,
            corpus_seq: row.corpus_seq,
            filename,
            storage_path: canonicalPath,
          };
          continue;
        }

        const directRes = await moveObjectAndCommitDb(adapter, row, canonicalPath);
        if (directRes.ok) {
          results[idx] = {
            ok: true,
            id: row.id,
            corpus_seq: row.corpus_seq,
            filename,
            previous_storage_path: row.storage_path,
            storage_path: canonicalPath,
          };
          continue;
        }

        if (directRes.alreadyExists) {
          const parkPath = buildTempCompactStoragePath(row.uploaded_by, row.batch_id);
          if (!parkPath) {
            results[idx] = {
              ok: false,
              id: row.id,
              corpus_seq: row.corpus_seq,
              filename,
              previous_storage_path: row.storage_path,
              error: directRes.error || 'Destination occupied and temp park path invalid.',
            };
            continue;
          }

          if (row.storage_path === parkPath) {
            parkedItems.push({ index: idx, row, parkPath, targetPath: canonicalPath });
            continue;
          }

          const parkRes = await moveObjectAndCommitDb(adapter, row, parkPath);
          if (parkRes.ok) {
            parkedItems.push({
              index: idx,
              row: { ...row, storage_path: parkPath },
              parkPath,
              targetPath: canonicalPath,
            });
          } else {
            results[idx] = {
              ok: false,
              id: row.id,
              corpus_seq: row.corpus_seq,
              filename,
              previous_storage_path: row.storage_path,
              error: parkRes.error || 'Failed parking colliding object.',
            };
          }
          continue;
        }

        results[idx] = {
          ok: false,
          id: row.id,
          corpus_seq: row.corpus_seq,
          filename,
          previous_storage_path: row.storage_path,
          error: directRes.error || 'Storage rename failed.',
        };
      }
    })
  );

  // Phase 2: Unpark temporary `.compact_` objects now that colliding source slots have moved
  let pendingParked = parkedItems;
  for (let pass = 0; pass < 6 && pendingParked.length > 0; pass += 1) {
    const nextPending: typeof parkedItems = [];
    let progressed = 0;
    for (const item of pendingParked) {
      const filename = formatCanonicalSerialFilename(item.row.corpus_seq);
      const unparkRes = await moveObjectAndCommitDb(adapter, item.row, item.targetPath);
      if (unparkRes.ok) {
        progressed += 1;
        results[item.index] = {
          ok: true,
          id: item.row.id,
          corpus_seq: item.row.corpus_seq,
          filename,
          previous_storage_path: item.parkPath,
          storage_path: item.targetPath,
        };
      } else if (unparkRes.alreadyExists) {
        nextPending.push(item);
      } else {
        results[item.index] = {
          ok: false,
          id: item.row.id,
          corpus_seq: item.row.corpus_seq,
          filename,
          previous_storage_path: item.parkPath,
          error: unparkRes.error || 'Failed finalizing parked storage object.',
        };
      }
    }
    pendingParked = nextPending;
    if (progressed === 0) break;
  }

  for (const remainingParked of pendingParked) {
    const filename = formatCanonicalSerialFilename(remainingParked.row.corpus_seq);
    results[remainingParked.index] = {
      ok: true,
      parked: true,
      id: remainingParked.row.id,
      corpus_seq: remainingParked.row.corpus_seq,
      filename,
      storage_path: remainingParked.parkPath,
    };
  }

  let renamed = 0;
  let skipped = 0;
  let parked = 0;
  let failed = 0;
  for (const r of results) {
    if (!r || !r.ok) failed += 1;
    else if (r.parked) parked += 1;
    else if (r.skipped || r.alreadyCanonical) skipped += 1;
    else renamed += 1;
  }

  return {
    ok: failed === 0,
    dry_run: false,
    processed: rows.length,
    renamed,
    skipped,
    parked,
    failed,
    results,
  };
}
