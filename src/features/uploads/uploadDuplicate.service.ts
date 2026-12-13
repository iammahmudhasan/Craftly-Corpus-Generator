import { supabase } from '../../lib/supabase';
import {
  chunkArray,
  createConcurrencyLimiter,
} from '../../lib/uploadDedupe';
import { withUploadTimeout } from './uploadZone.model';
import type {
  DuplicateCheckRpcRow,
  QueueItem,
} from './uploadZone.types';

export {
  buildProvisionalQueueItems,
  snapshotIncomingQueueFiles,
  streamPrepareQueueItems,
} from './uploadQueuePrep.model';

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

/** Pipelined server-duplicate coordinator that dispatches RPC checks per chunk as ZIPs finish hashing. */
export function createPipelinedServerDuplicateChecker(params: {
  userPresent: boolean;
  chunkSize: number;
  duplicateCheckRpcName: string;
  contentHashField: string;
  isCancelled: () => boolean;
  onChunkChecked: (
    checkedIds: Set<string>,
    dupMap: Map<string, string>,
    checkFailed: boolean
  ) => void;
}) {
  const {
    userPresent,
    chunkSize,
    duplicateCheckRpcName,
    contentHashField,
    isCancelled,
    onChunkChecked,
  } = params;
  const effectiveChunk = Math.max(1, chunkSize || 100);
  const buffer: QueueItem[] = [];
  const inFlight: Promise<void>[] = [];

  const flush = (forceAll: boolean) => {
    if (!userPresent || isCancelled()) {
      buffer.length = 0;
      return;
    }
    while (buffer.length >= effectiveChunk || (forceAll && buffer.length > 0)) {
      const slice = buffer.splice(0, effectiveChunk);
      const checkedIds = new Set(slice.map((s) => s.id));
      inFlight.push(
        checkServerDuplicatesForItems({
          userPresent: true,
          items: slice,
          chunkSize: effectiveChunk,
          duplicateCheckRpcName,
          contentHashField,
        }).then(({ dupMap, checkFailed }) => {
          if (isCancelled()) return;
          onChunkChecked(checkedIds, dupMap, checkFailed);
        })
      );
    }
  };

  return {
    enqueue: (items: QueueItem[]) => {
      if (!userPresent || items.length === 0) return;
      buffer.push(...items);
      flush(false);
    },
    finish: async () => {
      flush(true);
      if (inFlight.length > 0) await Promise.all(inFlight);
    },
  };
}
