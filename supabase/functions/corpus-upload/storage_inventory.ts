import { buildCoverageSnapshot, type CoverageTargetRow } from './static_worker.ts';

export async function fetchAllRows<T>(
  // deno-lint-ignore no-explicit-any
  queryFactory: (from: number, to: number) => any,
  pageSize = 1000
): Promise<T[]> {
  const all: T[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await queryFactory(from, from + pageSize - 1);
    if (error) throw new Error(error.message || 'Database pagination failed');
    const batch = (data ?? []) as T[];
    all.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

export async function loadCoverageContext(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  options: { limit?: number; afterFamily?: string; afterDomain?: string } = {}
) {
  const [rpcCoverage, recState] = await Promise.all([
    supabaseAdmin.rpc('get_corpus_coverage_snapshot', {
      p_limit: options.limit ?? 12,
      p_after_family: options.afterFamily ?? '',
      p_after_domain: options.afterDomain ?? '',
    }),
    supabaseAdmin
      .from('corpus_reconciliation_state')
      .select('*')
      .eq('id', 'primary')
      .maybeSingle(),
  ]);

  if (!rpcCoverage.error && rpcCoverage.data && typeof rpcCoverage.data === 'object') {
    const coverage = rpcCoverage.data as ReturnType<typeof buildCoverageSnapshot>;
    const stateRow = recState.data ?? {
      index_status: 'ready',
      last_reconciled_at: null,
      storage_objects_count: 0,
      indexed_archives_count: coverage.archives,
      missing_archives: [],
      unindexed_archives: [],
      removed_archives: [],
      audit_summary: {},
    };
    return { coverage, stateRow };
  }

  // No snapshot (the RPC failed or timed out): answer with an empty one rather than
  // reading the whole case index into this function, which only added load to a
  // database that was already too slow. Coverage is guidance in responses, never a gate.
  console.warn('coverage snapshot unavailable:', rpcCoverage.error?.message ?? 'no result');
  const coverage = {
    ...buildCoverageSnapshot([], [] as CoverageTargetRow[], 0, options),
    coverage_unavailable: true,
  };
  const stateRow = recState.data ?? {
    index_status: 'ready',
    last_reconciled_at: null,
    storage_objects_count: 0,
    indexed_archives_count: 0,
    missing_archives: [],
    unindexed_archives: [],
    removed_archives: [],
    audit_summary: {},
  };
  return { coverage, stateRow };
}
