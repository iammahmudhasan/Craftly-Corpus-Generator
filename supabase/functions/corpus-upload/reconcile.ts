import { computeZipContentSha256, readZipMembers, screenV21Archive, sha256Hex, type ScreenedArchive } from './static_worker.ts';
import { isR12ArchiveBytes, screenR12Archive } from './r12_worker.ts';

export const DEFAULT_RECONCILE_LIMIT = 1;
export const MAX_RECONCILE_LIMIT = 5;
export const DEFAULT_RECONCILE_BUDGET_MS = 15_000;
export const MAX_RECONCILE_BUDGET_MS = 30_000;
export const DEFAULT_PER_ITEM_BUDGET_MS = 4_500;
export const MAX_PER_ITEM_BUDGET_MS = 12_000;
export const DEFAULT_MAX_RECONCILE_ITEM_BYTES = 6 << 20; // 6 MiB safety ceiling per reconcile item

export interface ReconcileUploadRow {
  id: string;
  batch_id: string;
  uploaded_by: string;
  original_filename: string;
  storage_path: string;
  sha256: string | null;
  corpus_seq: number | null;
  dataset_name: string;
  model_version: string;
  file_size_bytes: number;
  status: string;
  created_at: string;
}

export interface ReconcileCursor {
  s: number | null;
  t?: string;
  i: string;
}

export interface ReconcileOptions {
  limit?: number;
  cursor?: string | null;
  offset?: number;
  budgetMs?: number;
  perItemBudgetMs?: number;
  maxItemBytes?: number;
  concurrency?: number;
  allowLegacyBaseline?: boolean;
  now?: () => number;
  screenFn?: (rawBytes: Uint8Array<ArrayBuffer>) => Promise<ScreenedArchive>;
}

export interface ReconcileItemIssue {
  batch_id: string;
  corpus_seq: number | null;
  reason: string;
}

export interface ReconcileSummary {
  ok: true;
  index_status: 'ready' | 'partial' | 'stale';
  last_reconciled_at: string;
  limit: number;
  processed_count: number;
  reconciled_count: number;
  skipped_count: number;
  deferred_count: number;
  remaining_unindexed: number;
  unindexed_count: number;
  next_cursor: string | null;
  next_offset: number | null;
  has_more: boolean;
  timed_out_early: boolean;
  elapsed_ms: number;
  deferred: ReconcileItemIssue[];
  errors: ReconcileItemIssue[];
}

export function clampReconcileLimit(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_RECONCILE_LIMIT;
  return Math.min(Math.max(Math.floor(num), 1), MAX_RECONCILE_LIMIT);
}

export function clampReconcileBudgetMs(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_RECONCILE_BUDGET_MS;
  return Math.min(Math.max(Math.floor(num), 50), MAX_RECONCILE_BUDGET_MS);
}

export function clampPerItemBudgetMs(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_PER_ITEM_BUDGET_MS;
  return Math.min(Math.max(Math.floor(num), 25), MAX_PER_ITEM_BUDGET_MS);
}

export function encodeReconcileCursor(seq: number | null, createdAt: string, id: string): string {
  const payload = JSON.stringify({ s: seq, t: createdAt, i: id });
  const bytes = new TextEncoder().encode(payload);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeReconcileCursor(raw: string): ReconcileCursor | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const seq = Number(trimmed);
    return Number.isSafeInteger(seq) && seq >= 0 ? { s: seq, i: '' } : null;
  }
  try {
    const padded = trimmed.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((trimmed.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let idx = 0; idx < binary.length; idx++) {
      bytes[idx] = binary.charCodeAt(idx);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      s?: unknown;
      t?: unknown;
      i?: unknown;
    };
    const validSeq =
      parsed.s === null ||
      (typeof parsed.s === 'number' && Number.isSafeInteger(parsed.s) && parsed.s >= 0);
    if (!validSeq || typeof parsed.i !== 'string') {
      return null;
    }
    if (parsed.t !== undefined && typeof parsed.t !== 'string') {
      return null;
    }
    return {
      s: parsed.s as number | null,
      ...(typeof parsed.t === 'string' ? { t: parsed.t } : {}),
      i: parsed.i,
    };
  } catch {
    return null;
  }
}

class ReconcileTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReconcileTimeoutError';
  }
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ReconcileTimeoutError(`${label} (${timeoutMs}ms)`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export interface ReconcileStoreAdapter {
  downloadArchive: (storagePath: string) => Promise<{ bytes: Uint8Array<ArrayBuffer> | null; error?: string }>;
  commitBaseline: (payload: Record<string, unknown>) => Promise<{ ok: boolean; idempotent?: boolean; reason?: string }>;
  saveReconciliationState: (patch: {
    index_status: 'ready' | 'partial' | 'stale';
    last_reconciled_at: string;
    indexed_archives_count: number;
  }) => Promise<void>;
}

export async function runBoundedReconcile(
  params: {
    candidateBatch: ReconcileUploadRow[];
    hasMoreAfterBatch: boolean;
    totalUnindexedBefore: number;
    indexedCountBefore: number;
    adapter: ReconcileStoreAdapter;
  },
  options: ReconcileOptions = {}
): Promise<ReconcileSummary> {
  const now = options.now ?? Date.now;
  const startedAt = now();
  const limit = clampReconcileLimit(options.limit);
  const budgetMs = clampReconcileBudgetMs(options.budgetMs);
  const perItemBudgetMs = clampPerItemBudgetMs(options.perItemBudgetMs);
  const maxItemBytes =
    typeof options.maxItemBytes === 'number' && options.maxItemBytes > 0
      ? options.maxItemBytes
      : DEFAULT_MAX_RECONCILE_ITEM_BYTES;
  const screenFn =
    options.screenFn ??
    (async (rawBytes: Uint8Array<ArrayBuffer>) => {
      if (await isR12ArchiveBytes(rawBytes, maxItemBytes)) {
        return await screenR12Archive(rawBytes, maxItemBytes, {
          requireToolReasoning: false,
          requireRepoGrounding: false,
          requireCourseCorrection: false,
        });
      }
      return await screenV21Archive(rawBytes, maxItemBytes, { buildRepairedZip: false });
    });
  const decodedCursor = options.cursor ? decodeReconcileCursor(options.cursor) : null;
  const offset =
    !decodedCursor && typeof options.offset === 'number' && Number.isInteger(options.offset) && options.offset >= 0
      ? options.offset
      : 0;

  const batch = params.candidateBatch.slice(0, limit);
  const truncatedFromCandidates = params.candidateBatch.length > batch.length;

  console.log(
    `[reconcile] start batch=${batch.length} limit=${limit} total_unindexed_before=${params.totalUnindexedBefore} budget_ms=${budgetMs} per_item_ms=${perItemBudgetMs}`
  );

  const concurrency = Math.max(1, Math.min(Math.trunc(options.concurrency ?? 1), Math.max(batch.length, 1)));

  let timedOutEarly = false;
  let processedCount = 0;
  let reconciledCount = 0;
  let skippedCount = 0;
  let lastProcessed: ReconcileUploadRow | null = null;
  const deferred: ReconcileItemIssue[] = [];
  const errors: ReconcileItemIssue[] = [];

  const processOne = async (up: ReconcileUploadRow) => {
    processedCount += 1;
    lastProcessed = up;

    if (typeof up.file_size_bytes === 'number' && up.file_size_bytes > maxItemBytes) {
      skippedCount += 1;
      deferred.push({
        batch_id: up.batch_id,
        corpus_seq: up.corpus_seq,
        reason: `Deferred: archive size (${up.file_size_bytes} bytes) exceeds ${maxItemBytes} bytes reconcile limit`,
      });
      return;
    }

    const remainingHandlerMs = Math.max(budgetMs - (now() - startedAt), 1);
    const itemTimeoutMs = Math.min(perItemBudgetMs, remainingHandlerMs);

    try {
      const result = await runWithTimeout(
        (async () => {
          const { bytes: rawBytes, error: dlErr } = await params.adapter.downloadArchive(up.storage_path);
          if (dlErr || !rawBytes) {
            return { kind: 'error' as const, reason: dlErr || 'Missing storage object' };
          }
          if (rawBytes.length > maxItemBytes) {
            return {
              kind: 'deferred' as const,
              reason: `Deferred: downloaded archive (${rawBytes.length} bytes) exceeds ${maxItemBytes} bytes limit`,
            };
          }

          const verifiedSha = await sha256Hex(rawBytes);
          if (up.sha256 && up.sha256 !== verifiedSha) {
            return { kind: 'error' as const, reason: 'Storage digest mismatch' };
          }
          const contentDigest = await computeZipContentSha256(rawBytes, maxItemBytes).catch(() => null);

          let screened: ScreenedArchive | null = null;
          let fallbackReason: string | null = null;
          try {
            screened = await screenFn(rawBytes);
          } catch (screenErr) {
            if (!options.allowLegacyBaseline) {
              throw screenErr;
            }
            fallbackReason = screenErr instanceof Error ? screenErr.message : 'Legacy screening fallback';
          }

          const caseRawHashes = screened
            ? Array.from(new Set(screened.cases.map((c) => c.raw_sha256).filter(Boolean)))
            : [];

          const buildBaselinePayload = (
            s: ScreenedArchive | null,
            overrideNoCases = false,
            note = ''
          ): Record<string, unknown> => ({
            batch_id: overrideNoCases || !s ? up.batch_id : s.batch_id,
            upload_batch_uuid: up.batch_id,
            published_corpus_seq: up.corpus_seq,
            source_sha256: verifiedSha,
            candidate_sha256: verifiedSha,
            ...(contentDigest ? { content_sha256: contentDigest } : {}),
            ...(caseRawHashes.length > 0 ? { case_raw_hashes: caseRawHashes } : {}),
            projection_hash: overrideNoCases || !s ? verifiedSha : s.projection_hash,
            mode: 'baseline',
            uploaded_by: up.uploaded_by,
            original_filename: up.original_filename,
            dataset_name: up.dataset_name,
            model_version: up.model_version,
            storage_path: up.storage_path,
            original_storage_path: up.storage_path,
            candidate_storage_path: up.storage_path,
            file_size_bytes: rawBytes.length,
            ...(!overrideNoCases && s && (s as { format_version?: string }).format_version === 'r12.1-zip/1'
              ? { format_version: 'r12.1-zip/1', r12_summary: (s as { summary?: unknown }).summary }
              : {}),
            case_count: overrideNoCases || !s ? 0 : s.case_count,
            role_row_count: overrideNoCases || !s ? 0 : s.role_row_count,
            events:
              overrideNoCases || !s
                ? [{ level: 'info', code: 'legacy_baseline_indexed', message: note || fallbackReason || 'Historical archive indexed' }]
                : s.events,
            cases: overrideNoCases || !s ? [] : s.cases,
            role_pairs: overrideNoCases || !s ? [] : s.role_pairs,
          });

          if (!screened && options.allowLegacyBaseline) {
            let memberCount = 0;
            try {
              const { members } = await readZipMembers(rawBytes, maxItemBytes);
              memberCount = members.size;
            } catch (zipErr) {
              const msg = zipErr instanceof Error ? zipErr.message : '';
              const hasZipSig = rawBytes.length >= 22 && rawBytes[0] === 0x50 && rawBytes[1] === 0x4b;
              if (hasZipSig && msg.startsWith('Missing V21 root member')) {
                memberCount = 1;
              } else {
                throw zipErr;
              }
            }
            if (memberCount === 0) {
              return { kind: 'error' as const, reason: fallbackReason || 'Empty ZIP archive' };
            }
            const commitRes = await params.adapter.commitBaseline(
              buildBaselinePayload(null, true, fallbackReason || 'Legacy archive registered')
            );
            if (!commitRes.ok) {
              return { kind: 'error' as const, reason: commitRes.reason || 'Failed legacy baseline commit' };
            }
            return { kind: 'ok' as const, idempotent: Boolean(commitRes.idempotent) };
          }

          let commitRes = await params.adapter.commitBaseline(buildBaselinePayload(screened));

          if (!commitRes.ok && options.allowLegacyBaseline) {
            commitRes = await params.adapter.commitBaseline(
              buildBaselinePayload(screened, true, commitRes.reason || 'Historical duplicate/conflict fallback')
            );
          }

          if (!commitRes.ok) {
            return { kind: 'error' as const, reason: commitRes.reason || 'Failed baseline commit' };
          }
          return { kind: 'ok' as const, idempotent: Boolean(commitRes.idempotent) };
        })(),
        itemTimeoutMs,
        'Per-item reconcile budget exceeded'
      );

      if (result.kind === 'ok') {
        if (result.idempotent) {
          skippedCount += 1;
        } else {
          reconciledCount += 1;
        }
      } else if (result.kind === 'deferred') {
        skippedCount += 1;
        deferred.push({ batch_id: up.batch_id, corpus_seq: up.corpus_seq, reason: result.reason });
      } else {
        errors.push({ batch_id: up.batch_id, corpus_seq: up.corpus_seq, reason: result.reason });
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Failed baseline screening';
      if (err instanceof ReconcileTimeoutError) {
        skippedCount += 1;
        deferred.push({ batch_id: up.batch_id, corpus_seq: up.corpus_seq, reason });
      } else {
        errors.push({ batch_id: up.batch_id, corpus_seq: up.corpus_seq, reason });
      }
    }
  };

  if (concurrency <= 1) {
    for (const up of batch) {
      const elapsedBefore = now() - startedAt;
      if (processedCount > 0 && elapsedBefore >= budgetMs) {
        timedOutEarly = true;
        break;
      }
      await processOne(up);
      if (processedCount < batch.length && now() - startedAt >= budgetMs) {
        timedOutEarly = true;
        break;
      }
    }
  } else {
    let cursorIdx = 0;
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (cursorIdx < batch.length) {
          if (processedCount > 0 && now() - startedAt >= budgetMs) {
            timedOutEarly = true;
            break;
          }
          const idx = cursorIdx++;
          const up = batch[idx];
          if (!up) break;
          await processOne(up);
        }
      })
    );
    if (batch.length > 0 && processedCount > 0) {
      lastProcessed = batch[Math.min(processedCount - 1, batch.length - 1)];
    }
  }

  const unvisitedInBatch = batch.length - processedCount;
  const hasMore = params.hasMoreAfterBatch || truncatedFromCandidates || unvisitedInBatch > 0;
  const remainingUnindexed = Math.max(0, params.totalUnindexedBefore - reconciledCount);
  const nextCursor =
    hasMore && lastProcessed
      ? encodeReconcileCursor(lastProcessed.corpus_seq, lastProcessed.created_at, lastProcessed.id)
      : null;
  // A timed-out item may still commit after we stop waiting, shrinking the unindexed list.
  // Step back by the deferred count so such a shift revisits an item instead of skipping one.
  const nextOffset =
    hasMore && !decodedCursor
      ? Math.max(offset, offset + (processedCount - reconciledCount) - deferred.length)
      : null;
  const actualIndexedCount = params.indexedCountBefore + reconciledCount;

  let nextStatus: 'ready' | 'partial' | 'stale' = 'ready';
  if (errors.length > 0 || deferred.length > 0) {
    nextStatus = 'partial';
  } else if (remainingUnindexed > 0 || hasMore) {
    nextStatus = 'stale';
  }

  const lastReconciledAt = new Date(now()).toISOString();
  await params.adapter.saveReconciliationState({
    index_status: nextStatus,
    last_reconciled_at: lastReconciledAt,
    indexed_archives_count: actualIndexedCount,
  });

  const elapsedMs = Math.max(0, now() - startedAt);
  console.log(
    `[reconcile] done processed=${processedCount} reconciled=${reconciledCount} skipped=${skippedCount} deferred=${deferred.length} errors=${errors.length} remaining=${remainingUnindexed} has_more=${hasMore} timed_out_early=${timedOutEarly} elapsed_ms=${elapsedMs}`
  );

  return {
    ok: true,
    index_status: nextStatus,
    last_reconciled_at: lastReconciledAt,
    limit,
    processed_count: processedCount,
    reconciled_count: reconciledCount,
    skipped_count: skippedCount,
    deferred_count: deferred.length,
    remaining_unindexed: remainingUnindexed,
    unindexed_count: remainingUnindexed,
    next_cursor: nextCursor,
    next_offset: nextOffset,
    has_more: hasMore,
    timed_out_early: timedOutEarly,
    elapsed_ms: elapsedMs,
    deferred,
    errors,
  };
}
