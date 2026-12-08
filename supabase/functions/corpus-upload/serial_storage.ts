export interface SerialStorageTargetRow {
  id: string;
  batch_id: string;
  uploaded_by: string;
  corpus_seq: number | null;
  original_filename: string;
  storage_path: string;
  status: string;
  is_trashed?: boolean;
}

export interface SerialStorageAdapter {
  fetchUploadById: (uploadId: string) => Promise<SerialStorageTargetRow | null>;
  moveStorageObject: (
    fromPath: string,
    toPath: string
  ) => Promise<{ ok: boolean; alreadyExists?: boolean; error?: string }>;
  storageObjectExists: (path: string) => Promise<boolean>;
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
  reason?: string;
  id: string;
  corpus_seq: number | null;
  filename: string | null;
  previous_storage_path?: string;
  storage_path?: string;
  error?: string;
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

export function isCanonicalSerialStoragePath(
  storagePath: string | null | undefined,
  uploadedBy: string | null | undefined,
  corpusSeq: number | null | undefined
): boolean {
  const expected = buildCanonicalSerialStoragePath(uploadedBy, corpusSeq);
  if (!expected || !storagePath) return false;
  return storagePath === expected;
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

  if (row.status === 'failed' || !canonicalPath || !serialFilename) {
    return {
      ok: true,
      skipped: true,
      reason: row.status === 'failed' ? 'failed_upload' : 'missing_serial',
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

  const moveRes = await adapter.moveStorageObject(row.storage_path, canonicalPath);
  if (!moveRes.ok) {
    if (moveRes.alreadyExists) {
      const targetExists = await adapter.storageObjectExists(canonicalPath);
      if (!targetExists) {
        return {
          ok: false,
          id: row.id,
          corpus_seq: row.corpus_seq,
          filename: serialFilename,
          previous_storage_path: row.storage_path,
          error: moveRes.error || 'Destination serial storage path conflict.',
        };
      }
    } else {
      return {
        ok: false,
        id: row.id,
        corpus_seq: row.corpus_seq,
        filename: serialFilename,
        previous_storage_path: row.storage_path,
        error: moveRes.error || 'Failed to move storage object to canonical serial filename.',
      };
    }
  }

  const dbRes = await adapter.updateStoragePathInDb(row.id, canonicalPath, row.storage_path);
  if (!dbRes.ok) {
    // Roll back Storage move so DB and bucket never diverge
    if (moveRes.ok) {
      await adapter.moveStorageObject(canonicalPath, row.storage_path).catch(() => {});
    }
    return {
      ok: false,
      id: row.id,
      corpus_seq: row.corpus_seq,
      filename: serialFilename,
      previous_storage_path: row.storage_path,
      error: dbRes.error || 'Failed updating DB storage_path after storage move.',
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
