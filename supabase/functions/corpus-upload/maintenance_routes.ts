import { auditStorageAndIndexReadOnly, runSliceReconcile } from './index_reconcile_slice.ts';
import { clampPerItemBudgetMs, clampReconcileBudgetMs, clampReconcileLimit, decodeReconcileCursor } from './reconcile.ts';
import { type RouteContext } from './route_context.ts';
import { runBoundedStorageAlignment } from './storage_adapters.ts';
import { loadCoverageContext } from './storage_inventory.ts';
import { repairSwappedAndAuditMissingStorage } from './storage_swap_repair.ts';
import { jsonResponse } from './upload_http.ts';

export async function handleReconcile(ctx: RouteContext): Promise<Response> {
  const { req, url, caller, supabaseAdmin } = ctx;
  if (!caller.isAdmin) {
    return jsonResponse({ error: 'Forbidden: reconciliation requires admin role.' }, 403);
  }

  let bodyParams: Record<string, unknown> = {};
  const reqContentType = (req.headers.get('Content-Type') || '').toLowerCase();
  if (reqContentType.includes('application/json')) {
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
  }

  const rawLimit =
    url.searchParams.get('limit') ??
    url.searchParams.get('batch_size') ??
    bodyParams.limit ??
    bodyParams.batch_size;
  const rawCursor =
    url.searchParams.get('cursor')?.trim() ??
    (typeof bodyParams.cursor === 'string' ? bodyParams.cursor.trim() : '') ??
    '';
  const cursor = rawCursor || null;
  if (cursor && !decodeReconcileCursor(cursor)) {
    return jsonResponse({ error: 'Invalid cursor parameter.' }, 400);
  }

  const rawOffset = url.searchParams.get('offset') ?? bodyParams.offset;
  let offset = 0;
  if (rawOffset !== null && rawOffset !== undefined && String(rawOffset).trim() !== '') {
    const parsedOffset = Number(rawOffset);
    if (!Number.isInteger(parsedOffset) || parsedOffset < 0) {
      return jsonResponse({ error: 'Invalid offset parameter. Must be a non-negative integer.' }, 400);
    }
    offset = parsedOffset;
  }

  const rawBudget = url.searchParams.get('budget_ms') ?? bodyParams.budget_ms;
  const rawPerItemBudget = url.searchParams.get('per_item_budget_ms') ?? bodyParams.per_item_budget_ms;
  const rawMaxItemBytes = url.searchParams.get('max_item_bytes') ?? bodyParams.max_item_bytes;
  const rawSeqMin = url.searchParams.get('seq_min') ?? bodyParams.seq_min;
  const rawSeqMax = url.searchParams.get('seq_max') ?? bodyParams.seq_max;
  const limit = clampReconcileLimit(rawLimit);
  const budgetMs = clampReconcileBudgetMs(rawBudget);
  const perItemBudgetMs = clampPerItemBudgetMs(rawPerItemBudget);
  const maxItemBytes =
    rawMaxItemBytes !== null && rawMaxItemBytes !== undefined && Number(rawMaxItemBytes) > 0
      ? Number(rawMaxItemBytes)
      : undefined;
  const seqMin =
    rawSeqMin !== null && rawSeqMin !== undefined && Number(rawSeqMin) >= 1
      ? Math.trunc(Number(rawSeqMin))
      : undefined;
  const seqMax =
    rawSeqMax !== null && rawSeqMax !== undefined && Number(rawSeqMax) >= 1
      ? Math.trunc(Number(rawSeqMax))
      : undefined;

  const summary = await runSliceReconcile(supabaseAdmin, {
    limit,
    cursor,
    offset,
    budgetMs,
    perItemBudgetMs,
    maxItemBytes,
    seqMin,
    seqMax,
  });

  if (!summary.has_more && summary.remaining_unindexed === 0 && !seqMin && !seqMax) {
    await auditStorageAndIndexReadOnly(supabaseAdmin).catch(() => null);
  }

  const includeCoverage =
    (url.searchParams.get('include_coverage') === '1' || bodyParams.include_coverage === true) &&
    summary.elapsed_ms < 5_000;
  const coveragePayload = includeCoverage
    ? { coverage: (await loadCoverageContext(supabaseAdmin)).coverage }
    : {};

  return jsonResponse({
    code: 'reconciled',
    ...(summary || {}),
    ...coveragePayload,
  });
}

export async function handleSerialBackfill(ctx: RouteContext): Promise<Response> {
  const { req, url, action, caller, supabaseAdmin } = ctx;
  if (req.method !== 'POST') {
    return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
  }
  if (!caller.isAdmin) {
    return jsonResponse({ error: `Forbidden: ${action} requires admin role.` }, 403);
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

  const rawLimit = Number(url.searchParams.get('limit') ?? bodyParams.limit ?? 150);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 500) : 150;
  const dryRun =
    url.searchParams.get('dry_run') === '1' ||
    bodyParams.dry_run === true ||
    bodyParams.dryRun === true;
  const includeTrashed = bodyParams.include_trashed === true;

  if (!dryRun) {
    // Only gives numbers to active rows that have none; existing serials are permanent.
    const { error: compactErr } = await supabaseAdmin.rpc('compact_corpus_upload_sequences');
    if (compactErr) {
      return jsonResponse({ error: compactErr.message || 'Serial fill failed' }, 500);
    }
  }

  const summary = await runBoundedStorageAlignment(supabaseAdmin, {
    limit,
    dryRun,
    includeTrashed,
  });
  return jsonResponse(summary);
}

export async function handleRepairStorageSwaps(ctx: RouteContext): Promise<Response> {
  const { req, url, caller, supabaseAdmin } = ctx;
  if (req.method !== 'POST') {
    return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
  }
  if (!caller.isAdmin) {
    return jsonResponse({ error: 'Forbidden: storage swap repair requires admin role.' }, 403);
  }
  let bodyParams: Record<string, unknown> = {};
  try {
    const text = (await req.text()).trim();
    if (text) bodyParams = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }
  const minSeq = Math.max(1, Math.trunc(Number(url.searchParams.get('min_seq') ?? bodyParams.min_seq ?? 1)));
  const maxSeq = Math.max(minSeq, Math.trunc(Number(url.searchParams.get('max_seq') ?? bodyParams.max_seq ?? 999999)));
  const dryRun = url.searchParams.get('dry_run') === '1' || bodyParams.dry_run === true;
  const report = await repairSwappedAndAuditMissingStorage(supabaseAdmin, { minSeq, maxSeq, dryRun });
  return jsonResponse(report);
}

export async function handleCleanupOrphanedStorage(ctx: RouteContext): Promise<Response> {
  const { req, url, caller, supabaseAdmin } = ctx;
  if (req.method !== 'POST') {
    return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
  }
  if (!caller.isAdmin) {
    return jsonResponse({ error: 'Forbidden: orphan cleanup requires admin role.' }, 403);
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

  const rawLimit = Number(url.searchParams.get('limit') ?? bodyParams.limit ?? 100);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 100;
  const rawMinAge = Number(bodyParams.min_age_minutes ?? url.searchParams.get('min_age_minutes') ?? 60);
  const minAgeMinutes = Number.isFinite(rawMinAge) ? Math.min(Math.max(Math.trunc(rawMinAge), 5), 525600) : 60;
  const dryRun =
    url.searchParams.get('dry_run') === '1' ||
    bodyParams.dry_run === true ||
    bodyParams.dryRun === true;

  const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc(
    'list_orphaned_corpus_storage_objects',
    {
      p_limit: limit,
      p_min_age_minutes: minAgeMinutes,
    }
  );
  if (rpcErr) {
    return jsonResponse({ error: rpcErr.message || 'Orphaned storage lookup failed' }, 500);
  }

  const parsed = (rpcData ?? {}) as {
    total_orphans?: number;
    objects?: { storage_path?: string; size_bytes?: number; created_at?: string }[];
  };
  const totalBefore = Number(parsed.total_orphans || 0);
  const candidates = Array.isArray(parsed.objects) ? parsed.objects : [];
  const candidatePaths = candidates
    .map((c) => String(c?.storage_path || '').trim())
    .filter((p) => Boolean(p) && !/(^|\/)\.\.(\/|$)/.test(p));

  if (dryRun || candidatePaths.length === 0) {
    return jsonResponse({
      ok: true,
      dry_run: dryRun,
      total_orphans_before: totalBefore,
      deleted: 0,
      remaining_orphans: totalBefore,
      done: totalBefore === 0,
      sample: candidates.slice(0, 25),
    });
  }

  // Secondary runtime guard: re-verify none of candidatePaths were referenced concurrently
  const { data: liveRefs, error: refErr } = await supabaseAdmin
    .from('corpus_uploads')
    .select('storage_path')
    .in('storage_path', candidatePaths);
  if (refErr) {
    return jsonResponse({ error: refErr.message || 'Failed re-verifying upload references' }, 500);
  }
  const referencedSet = new Set(
    ((liveRefs ?? []) as { storage_path?: string | null }[])
      .map((r) => String(r.storage_path || '').trim())
      .filter(Boolean)
  );
  const safeDeletePaths = candidatePaths.filter((p) => !referencedSet.has(p));

  let deletedCount = 0;
  if (safeDeletePaths.length > 0) {
    const { data: removedRows, error: rmErr } = await supabaseAdmin.storage
      .from('corpus-archives')
      .remove(safeDeletePaths);
    if (rmErr) {
      return jsonResponse({ error: rmErr.message || 'Storage remove failed' }, 500);
    }
    deletedCount = Array.isArray(removedRows) ? removedRows.length : safeDeletePaths.length;
  }

  const remaining = Math.max(totalBefore - deletedCount, 0);
  if (remaining === 0) {
    await auditStorageAndIndexReadOnly(supabaseAdmin).catch(() => null);
  }

  return jsonResponse({
    ok: true,
    dry_run: false,
    total_orphans_before: totalBefore,
    deleted: deletedCount,
    skipped_referenced: candidatePaths.length - safeDeletePaths.length,
    remaining_orphans: remaining,
    done: remaining === 0,
  });
}
