import { auditStorageAndIndexReadOnly, runSliceReconcile } from './index_reconcile_slice.ts';
import { clampReconcileLimit, decodeReconcileCursor, type ReconcileSummary } from './reconcile.ts';
import { type RouteContext } from './route_context.ts';
import { GENERATION_TIP } from './static_worker.ts';
import { loadCoverageContext } from './storage_inventory.ts';
import { jsonResponse } from './upload_http.ts';

export async function handleGenerationPlan(ctx: RouteContext): Promise<Response> {
  const { url, caller, supabaseAdmin } = ctx;
  const doReconcile = url.searchParams.get('reconcile') === '1' && caller.isAdmin;
  const reconcileCursor = url.searchParams.get('cursor')?.trim() || null;
  if (doReconcile && reconcileCursor && !decodeReconcileCursor(reconcileCursor)) {
    return jsonResponse({ error: 'Invalid cursor parameter.' }, 400);
  }
  const reconcileBatchSize = url.searchParams.get('batch_size');
  const reconcileOffsetRaw = url.searchParams.get('offset');
  const reconcileOffset = reconcileOffsetRaw ? Number(reconcileOffsetRaw) : 0;

  let reconcileSummary: ReconcileSummary | null = null;
  if (doReconcile) {
    reconcileSummary = await runSliceReconcile(supabaseAdmin, {
      limit: clampReconcileLimit(reconcileBatchSize),
      cursor: reconcileCursor,
      offset: Number.isInteger(reconcileOffset) && reconcileOffset >= 0 ? reconcileOffset : 0,
    });
  } else if (caller.isAdmin) {
    await auditStorageAndIndexReadOnly(supabaseAdmin);
  } else {
    // Prevent unprivileged contributor GET polling from forcing full-bucket/table scans
    const { data: recMeta } = await supabaseAdmin
      .from('corpus_reconciliation_state')
      .select('last_reconciled_at')
      .eq('id', 'primary')
      .maybeSingle();
    const lastMs = recMeta?.last_reconciled_at ? Date.parse(recMeta.last_reconciled_at) : NaN;
    if (!Number.isFinite(lastMs) || Date.now() - lastMs > 5 * 60_000) {
      await auditStorageAndIndexReadOnly(supabaseAdmin);
    }
  }

  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || '12') || 12, 1), 200);
  const afterFamily = url.searchParams.get('after_family') || '';
  const afterDomain = url.searchParams.get('after_domain') || '';
  const { coverage, stateRow } = await loadCoverageContext(supabaseAdmin, {
    limit,
    afterFamily,
    afterDomain,
  });

  const ready = stateRow.index_status === 'ready';
  if (!ready) {
    coverage.suggested_gaps = [];
    return jsonResponse(
      {
        code: 'index_incomplete',
        index_status: stateRow.index_status,
        last_reconciled_at: stateRow.last_reconciled_at,
        publication_withheld: true,
        missing_archives: stateRow.missing_archives ?? [],
        unindexed_archives: stateRow.unindexed_archives ?? [],
        removed_archives: stateRow.removed_archives ?? [],
        audit_summary: stateRow.audit_summary ?? {},
        ...(reconcileSummary ? { reconcile_batch: reconcileSummary } : {}),
        coverage,
        training_authorized: false,
        next_action:
          'Index scan is partial or stale. Publication is withheld until missing or removed archives are reconciled.',
      },
      503
    );
  }

  const targetPopulation = coverage.suggested_gaps[0] ?? null;
  return jsonResponse({
    code: 'generation_plan',
    index_status: stateRow.index_status,
    last_reconciled_at: stateRow.last_reconciled_at,
    publication_withheld: false,
    audit_summary: stateRow.audit_summary ?? {},
    ...(reconcileSummary ? { reconcile_batch: reconcileSummary } : {}),
    target_population: targetPopulation,
    coverage,
    training_authorized: false,
    next_action:
      coverage.suggested_gaps.length > 0
        ? 'Choose an under-target group for the next new primary case, then POST the ZIP to this same URL.'
        : 'Configured targets are met. Design a workflow with a distinct decision, source of authority, evidence conflict, or verification method.',
    variation_guidance: GENERATION_TIP,
  });
}
