import { supabase } from '../../lib/supabase';
import {
  chunkArray,
  createConcurrencyLimiter,
  isValidZipFileMeta,
  type IncomingHashCandidate,
} from '../../lib/uploadDedupe';
import type { R12Summary } from '../../lib/r12Validator';
import { withUploadTimeout } from './uploadZone.model';
import type {
  DuplicateCheckRpcRow,
  QueueItem,
  SnapshotZipResult,
} from './uploadZone.types';

/** Snapshot incoming ZIP files into memory, extract hashes, and run R12 pre-validation. */
export async function snapshotIncomingQueueFiles(params: {
  incoming: File[];
  maxFileSizeBytes: number;
  snapshotFile: (file: File) => Promise<SnapshotZipResult>;
}): Promise<IncomingHashCandidate<File>[]> {
  const { incoming, maxFileSizeBytes, snapshotFile } = params;
  const snapLimit = createConcurrencyLimiter(16);
  return Promise.all(
    incoming.map((file) =>
      snapLimit(async () => {
        const id = crypto.randomUUID();
        let snappedFile = file;
        let sha256: string | null = null;
        let contentSha256: string | null = null;
        let v21BatchId: string | null = null;
        let v21CaseIds: string[] = [];
        let v21CaseRawHashes: string[] = [];
        let validationError: string | null = null;
        let r12Summary: R12Summary | null = null;
        let readError: string | null = null;

        if (isValidZipFileMeta(file.name, file.type) && file.size <= maxFileSizeBytes) {
          const snap = await snapshotFile(file);
          snappedFile = snap.file;
          sha256 = snap.sha256;
          contentSha256 = snap.contentSha256;
          v21BatchId = snap.v21BatchId;
          v21CaseIds = snap.v21CaseIds;
          v21CaseRawHashes = snap.v21CaseRawHashes;
          validationError = snap.r12Defect ?? null;
          r12Summary = snap.r12Summary ?? null;
          readError = snap.readError;
        }
        return {
          id,
          file: snappedFile,
          name: file.name,
          size: file.size,
          type: file.type,
          sha256,
          contentSha256,
          v21BatchId,
          v21CaseIds,
          v21CaseRawHashes,
          validationError,
          r12Summary,
          readError,
        };
      })
    )
  );
}

/** Query server RPC (and legacy own-row hash fallback) for existing corpus duplicates. */
export async function checkServerDuplicatesForItems(params: {
  userPresent: boolean;
  items: QueueItem[];
  chunkSize: number;
  duplicateCheckRpcName: string;
  contentHashField: string;
}): Promise<{ dupMap: Map<string, string>; checkFailed: boolean }> {
  const { userPresent, items, chunkSize, duplicateCheckRpcName, contentHashField } = params;
  const dupMap = new Map<string, string>();
  if (!userPresent || items.length === 0) {
    return { dupMap, checkFailed: false };
  }

  const payloadItems = items
    .filter((it) =>
      Boolean(
        it.sha256 ||
          it.contentSha256 ||
          it.v21BatchId ||
          it.v21CaseRawHashes?.length ||
          it.v21CaseIds?.length
      )
    )
    .map((it) => ({
      id: it.id,
      sha256: it.sha256 ?? null,
      [contentHashField]: it.contentSha256 ?? null,
      batch_id: it.v21BatchId ?? null,
      case_raw_hashes: it.v21CaseRawHashes ?? [],
      case_ids: it.v21CaseIds ?? [],
    }));

  if (payloadItems.length === 0) {
    return { dupMap, checkFailed: false };
  }

  let checkFailed = false;
  const runRpcChunk = createConcurrencyLimiter(3);
  await Promise.all(
    chunkArray(payloadItems, chunkSize).map((chunk) =>
      runRpcChunk(async () => {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const { data, error } = await withUploadTimeout(
              supabase.rpc(duplicateCheckRpcName, { p_items: chunk }),
              25000,
              'Duplicate check timed out'
            );
            if (!error && Array.isArray(data)) {
              for (const row of data as DuplicateCheckRpcRow[]) {
                if (row.is_duplicate && row.item_id) {
                  dupMap.set(
                    row.item_id,
                    row.reason || 'Already uploaded (duplicate corpus)'
                  );
                }
              }
              return;
            }
          } catch {
            // Retry once on transient timeout/network error
          }
          if (attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
        }
        checkFailed = true;
      })
    )
  );

  // Legacy fallback if global RPC is unavailable
  if (checkFailed) {
    try {
      const ownHashes = Array.from(
        new Set(payloadItems.map((p) => p.sha256).filter((h): h is string => Boolean(h)))
      );
      const foundOwn = new Set<string>();
      await Promise.all(
        chunkArray(ownHashes, 200).map(async (hashChunk) => {
          const { data: existingRows, error: ownErr } = await withUploadTimeout(
            supabase
              .from('corpus_uploads')
              .select('sha256')
              .in('sha256', hashChunk)
              .eq('is_trashed', false)
              .neq('status', 'failed'),
            5000,
            'Own duplicate check timed out'
          );
          if (!ownErr && existingRows) {
            for (const row of existingRows as { sha256: string | null }[]) {
              if (row.sha256) foundOwn.add(row.sha256);
            }
          }
        })
      );
      if (foundOwn.size > 0) {
        for (const p of payloadItems) {
          if (p.sha256 && foundOwn.has(p.sha256) && !dupMap.has(p.id)) {
            dupMap.set(p.id, 'Already uploaded (exact file match)');
          }
        }
      }
    } catch {
      // Database BEFORE INSERT trigger enforces duplicate rejection atomically
    }
  }

  return { dupMap, checkFailed };
}
