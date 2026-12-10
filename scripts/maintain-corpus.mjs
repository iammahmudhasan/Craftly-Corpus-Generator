#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { maskSecret, resolveFunctionsBaseUrl } from './check-api-health.mjs';
import { loadEnvFile } from './craftly-corpus.mjs';

async function postJson(fetchImpl, url, apiKey, body, timeoutMs = 90000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, raw_preview: json ? undefined : text.slice(0, 200) };
  } finally {
    clearTimeout(timer);
  }
}

export async function runCorpusMaintenance({
  env = process.env,
  fetchImpl = globalThis.fetch,
  align = true,
  sha256 = true,
  pruneOrphans = false,
  reconcile = false,
  alignLimit = 100,
  shaLimit = 20,
  orphanLimit = 100,
  reconcileWorkers = 2,
  maxRounds = 600,
  dryRun = false,
  onProgress,
} = {}) {
  const supabaseUrl = String(env.VITE_SUPABASE_URL || '').trim();
  const corpusUrl = String(env.CRAFTLY_CORPUS_URL || '').trim();
  const apiKey = String(env.CRAFTLY_CLI_KEY || '').trim();
  const baseUrl = resolveFunctionsBaseUrl({ supabaseUrl, corpusUrl });

  if (!baseUrl) {
    throw new Error('VITE_SUPABASE_URL or CRAFTLY_CORPUS_URL must be configured in environment or .env');
  }
  if (!apiKey) {
    throw new Error('CRAFTLY_CLI_KEY must be configured in environment or .env');
  }

  const summary = {
    ok: true,
    dry_run: dryRun,
    functions_base_url: baseUrl,
    cli_key: maskSecret(apiKey),
    align_storage: align
      ? {
          rounds: 0,
          renamed: 0,
          parked: 0,
          skipped: 0,
          failed: 0,
          remaining_non_canonical: 0,
          done: false,
        }
      : null,
    backfill_sha256: sha256
      ? {
          rounds: 0,
          backfilled: 0,
          remaining_sha256: 0,
          errors: [],
          done: false,
        }
      : null,
    prune_orphans: pruneOrphans
      ? {
          rounds: 0,
          deleted: 0,
          remaining_orphans: 0,
          done: false,
        }
      : null,
    reconcile_index: reconcile
      ? {
          rounds: 0,
          reconciled: 0,
          skipped: 0,
          deferred: 0,
          errors: 0,
          remaining_unindexed: 0,
          index_status: 'unknown',
          done: false,
        }
      : null,
  };

  if (align && summary.align_storage) {
    let stagnantRounds = 0;
    for (let round = 0; round < maxRounds; round += 1) {
      const res = await postJson(
        fetchImpl,
        `${baseUrl}/corpus-upload?action=align_serial_storage`,
        apiKey,
        { dry_run: dryRun, limit: alignLimit }
      );
      if (!res.ok || !res.json) {
        summary.ok = false;
        summary.align_storage.failed += 1;
        summary.align_storage.last_error = res.json?.error || res.raw_preview || `HTTP ${res.status}`;
        break;
      }

      const payload = res.json;
      summary.align_storage.rounds += 1;
      summary.align_storage.renamed += Number(payload.renamed || 0);
      summary.align_storage.parked += Number(payload.parked || 0);
      summary.align_storage.skipped += Number(payload.skipped || 0);
      summary.align_storage.failed += Number(payload.failed || 0);
      summary.align_storage.remaining_non_canonical = Number(payload.remaining_non_canonical || 0);
      summary.align_storage.done = Boolean(payload.done);

      if (typeof onProgress === 'function') {
        onProgress({ stage: 'align_storage', round: summary.align_storage.rounds, payload });
      }

      if (dryRun || payload.done || Number(payload.remaining_non_canonical || 0) <= 0) {
        summary.align_storage.done = !dryRun || Number(payload.remaining_non_canonical || 0) === 0;
        break;
      }

      if (Number(payload.failed || 0) > 0 && Number(payload.renamed || 0) === 0 && Number(payload.parked || 0) === 0) {
        summary.ok = false;
        break;
      }

      if (Number(payload.renamed || 0) === 0 && Number(payload.skipped || 0) === 0) {
        stagnantRounds += 1;
        if (stagnantRounds >= 2) {
          summary.ok = false;
          summary.align_storage.last_error =
            Number(payload.parked || 0) > 0
              ? 'Alignment stalled: destination canonical path(s) blocked by existing Storage object(s).'
              : 'Alignment stalled with 0 renamed items.';
          break;
        }
      } else {
        stagnantRounds = 0;
      }
    }
  }

  if (sha256 && summary.backfill_sha256) {
    if (dryRun) {
      const statsRes = await fetchImpl(`${baseUrl}/corpus-api?action=stats`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      const statsJson = await statsRes.json().catch(() => null);
      summary.backfill_sha256.remaining_sha256 = Number(statsJson?.missing_sha256_count || 0);
      summary.backfill_sha256.done = summary.backfill_sha256.remaining_sha256 === 0;
    } else {
      for (let round = 0; round < maxRounds; round += 1) {
        const res = await postJson(
          fetchImpl,
          `${baseUrl}/corpus-api?action=backfill&limit=${Math.max(1, Math.min(100, shaLimit))}`,
          apiKey
        );
        if (!res.ok || !res.json) {
          summary.ok = false;
          summary.backfill_sha256.last_error = res.json?.error || res.raw_preview || `HTTP ${res.status}`;
          break;
        }

        const payload = res.json;
        const added = Number(payload.backfilled_sha256 || 0);
        const remaining = Number(payload.remaining_sha256 || 0);
        summary.backfill_sha256.rounds += 1;
        summary.backfill_sha256.backfilled += added;
        summary.backfill_sha256.remaining_sha256 = remaining;
        if (Array.isArray(payload.errors) && payload.errors.length > 0) {
          summary.backfill_sha256.errors.push(...payload.errors.slice(0, 10));
        }

        if (typeof onProgress === 'function') {
          onProgress({ stage: 'backfill_sha256', round: summary.backfill_sha256.rounds, payload });
        }

        if (remaining <= 0 || added === 0) {
          summary.backfill_sha256.done = remaining <= 0;
          if (remaining > 0 && added === 0) {
            summary.ok = false;
          }
          break;
        }
      }
    }
  }

  if (pruneOrphans && summary.prune_orphans) {
    for (let round = 0; round < maxRounds; round += 1) {
      const res = await postJson(
        fetchImpl,
        `${baseUrl}/corpus-upload?action=cleanup_orphaned_storage`,
        apiKey,
        { dry_run: dryRun, limit: orphanLimit }
      );
      if (!res.ok || !res.json) {
        summary.ok = false;
        summary.prune_orphans.last_error = res.json?.error || res.raw_preview || `HTTP ${res.status}`;
        break;
      }
      const payload = res.json;
      const deleted = Number(payload.deleted || 0);
      const remaining = Number(payload.remaining_orphans || 0);
      summary.prune_orphans.rounds += 1;
      summary.prune_orphans.deleted += deleted;
      summary.prune_orphans.remaining_orphans = remaining;
      summary.prune_orphans.done = Boolean(payload.done) || remaining <= 0;

      if (typeof onProgress === 'function') {
        onProgress({ stage: 'prune_orphans', round: summary.prune_orphans.rounds, payload });
      }
      if (dryRun || summary.prune_orphans.done || deleted === 0) {
        break;
      }
    }
  }

  if (reconcile && summary.reconcile_index) {
    if (dryRun) {
      const planRes = await fetchImpl(`${baseUrl}/corpus-upload`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      const planJson = await planRes.json().catch(() => ({}));
      const unindexedArr = Array.isArray(planJson?.unindexed_archives) ? planJson.unindexed_archives.length : 0;
      summary.reconcile_index.index_status = String(planJson?.index_status || (planRes.ok ? 'ready' : 'unknown'));
      summary.reconcile_index.remaining_unindexed = unindexedArr;
      summary.reconcile_index.done = planRes.ok && summary.reconcile_index.index_status === 'ready';
    } else {
      const statsRes = await fetchImpl(`${baseUrl}/corpus-api?action=stats`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      const statsJson = await statsRes.json().catch(() => ({}));
      const highestSeq = Math.max(0, Number(statsJson?.highest_corpus_seq || statsJson?.total_count || 0));
      const workerCount = highestSeq >= 50 ? Math.max(1, Math.min(10, reconcileWorkers)) : 1;
      const chunkSize = highestSeq > 0 ? Math.ceil(highestSeq / workerCount) : 0;

      const ranges =
        workerCount > 1 && chunkSize > 0
          ? Array.from({ length: workerCount }, (_, idx) => ({
              seqMin: idx * chunkSize + 1,
              seqMax: Math.min((idx + 1) * chunkSize, highestSeq),
            })).filter((r) => r.seqMin <= r.seqMax)
          : [{}];

      await Promise.all(
        ranges.map(async (range, workerIdx) => {
          let cursor = null;
          let offset = 0;
          for (let round = 0; round < maxRounds; round += 1) {
            let res = null;
            for (let attempt = 0; attempt < 3; attempt += 1) {
              try {
                res = await postJson(
                  fetchImpl,
                  `${baseUrl}/corpus-upload?action=reconcile&limit=5`,
                  apiKey,
                  {
                    limit: 5,
                    budget_ms: 25000,
                    per_item_budget_ms: 12000,
                    ...(cursor ? { cursor } : { offset }),
                    ...(range.seqMin ? { seq_min: range.seqMin, seq_max: range.seqMax } : {}),
                  },
                  90000
                );
                if (res.ok || (res.status >= 400 && res.status < 500)) break;
              } catch (err) {
                if (attempt === 2) {
                  res = {
                    ok: false,
                    status: 0,
                    json: null,
                    raw_preview: err instanceof Error ? err.message : String(err),
                  };
                }
              }
            }
            if (!res || !res.ok || !res.json) {
              summary.ok = false;
              summary.reconcile_index.errors += 1;
              summary.reconcile_index.last_error = res?.json?.error || res?.raw_preview || `HTTP ${res?.status ?? 0}`;
              break;
            }
            const payload = res.json;
            const reconciledThisRound = Number(payload.reconciled_count || 0);
            const deferredThisRound = Number(payload.deferred_count || 0);
            summary.reconcile_index.rounds += 1;
            summary.reconcile_index.reconciled += reconciledThisRound;
            summary.reconcile_index.skipped += Number(payload.skipped_count || 0);
            summary.reconcile_index.deferred += deferredThisRound;
            summary.reconcile_index.errors += Array.isArray(payload.errors) ? payload.errors.length : 0;
            if (typeof onProgress === 'function') {
              onProgress({
                stage: 'reconcile_index',
                worker: workerIdx + 1,
                round: summary.reconcile_index.rounds,
                payload,
              });
            }
            if (!payload.has_more || Number(payload.processed_count || 0) === 0) {
              break;
            }
            // Advance cursor past permanent errors/processed slice when no items timed out,
            // or when nothing in this slice made progress.
            if (deferredThisRound === 0 || reconciledThisRound === 0) {
              if (payload.next_cursor) {
                cursor = payload.next_cursor;
              } else if (typeof payload.next_offset === 'number') {
                offset = payload.next_offset;
              } else {
                break;
              }
            }
          }
        })
      );

      // Final full audit pass without range filter so corpus_reconciliation_state flips cleanly to 'ready'
      const finalRes = await postJson(
        fetchImpl,
        `${baseUrl}/corpus-upload?action=reconcile&limit=5`,
        apiKey,
        { limit: 5, budget_ms: 25000, per_item_budget_ms: 10000 },
        60000
      );
      if (finalRes.ok && finalRes.json) {
        summary.reconcile_index.index_status = String(finalRes.json.index_status || 'unknown');
        summary.reconcile_index.remaining_unindexed = Number(finalRes.json.remaining_unindexed || 0);
        summary.reconcile_index.done =
          finalRes.json.index_status === 'ready' && summary.reconcile_index.remaining_unindexed === 0;
      }
    }
  }

  return summary;
}

async function main() {
  loadEnvFile();
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has('--dry-run');
  const hasExplicitStage =
    args.has('--align') ||
    args.has('--sha256') ||
    args.has('--prune-orphans') ||
    args.has('--reconcile');
  const align = args.has('--all') || args.has('--align') || !hasExplicitStage;
  const sha256 = args.has('--all') || args.has('--sha256') || !hasExplicitStage;
  const pruneOrphans = args.has('--all') || args.has('--prune-orphans');
  const reconcile = args.has('--all') || args.has('--reconcile');
  const workersArg = process.argv.find((a) => a.startsWith('--workers='));
  const parsedWorkers = workersArg ? Number(workersArg.split('=')[1]) : undefined;
  const reconcileWorkers =
    parsedWorkers && Number.isFinite(parsedWorkers) && parsedWorkers >= 1
      ? Math.min(10, Math.trunc(parsedWorkers))
      : 6;

  const result = await runCorpusMaintenance({
    align,
    sha256,
    pruneOrphans,
    reconcile,
    reconcileWorkers,
    dryRun,
    onProgress: ({ stage, worker, round, payload }) => {
      if (stage === 'align_storage') {
        console.error(
          `[maintain:align] round=${round} renamed=${payload.renamed} parked=${payload.parked} remaining=${payload.remaining_non_canonical}`
        );
      } else if (stage === 'backfill_sha256') {
        console.error(
          `[maintain:sha256] round=${round} backfilled=${payload.backfilled_sha256} remaining=${payload.remaining_sha256}`
        );
      } else if (stage === 'prune_orphans') {
        console.error(
          `[maintain:orphans] round=${round} deleted=${payload.deleted} remaining=${payload.remaining_orphans}`
        );
      } else if (stage === 'reconcile_index') {
        console.error(
          `[maintain:reconcile] worker=${worker ?? 1} round=${round} reconciled=${payload.reconciled_count} remaining=${payload.remaining_unindexed} status=${payload.index_status}`
        );
      }
    },
  });

  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) {
    process.exitCode = 1;
  }
}

const isMainModule =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
