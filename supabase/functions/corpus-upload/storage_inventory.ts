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

  const [targets, activeBatches, cases] = await Promise.all([
    fetchAllRows<{ id: string; where_clause: Record<string, string>; min_roots: number }>(
      (from, to) =>
        supabaseAdmin.from('corpus_coverage_targets').select('id, where_clause, min_roots').range(from, to)
    ),
    fetchAllRows<{ batch_id: string }>(
      (from, to) =>
        supabaseAdmin
          .from('corpus_index_batches')
          .select('batch_id')
          .eq('indexed_active', true)
          .range(from, to)
    ),
    fetchAllRows<{
      cid: string;
      is_root: boolean;
      norm_sha256: string;
      track: string;
      language: string;
      difficulty: string;
      family: string;
      domain: string;
      keywords: string[];
    }>((from, to) =>
      supabaseAdmin
        .from('corpus_index_cases')
        .select('cid, is_root, norm_sha256, track, language, difficulty, family, domain, keywords')
        .range(from, to)
    ),
  ]);

  const coverage = buildCoverageSnapshot(cases, targets as CoverageTargetRow[], activeBatches.length, options);
  const stateRow = recState.data ?? {
    index_status: 'ready',
    last_reconciled_at: null,
    storage_objects_count: 0,
    indexed_archives_count: activeBatches.length,
    missing_archives: [],
    unindexed_archives: [],
    removed_archives: [],
    audit_summary: {},
  };
  return { coverage, stateRow };
}

export async function listAllBucketObjects(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  bucket: string
): Promise<string[]> {
  const paths: string[] = [];
  const queue: string[] = [''];
  while (queue.length > 0) {
    const prefix = queue.shift() as string;
    let offset = 0;
    while (true) {
      const { data, error } = await supabaseAdmin.storage.from(bucket).list(prefix, {
        limit: 1000,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });
      if (error || !Array.isArray(data) || data.length === 0) break;
      for (const entry of data as { id: string | null; name: string }[]) {
        if (!entry.name || entry.name === '.emptyFolderPlaceholder') continue;
        const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.id === null) {
          queue.push(fullPath);
        } else {
          paths.push(fullPath);
        }
      }
      if (data.length < 1000) break;
      offset += 1000;
    }
  }
  return paths;
}

export async function inspectStorageAndUploads(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  allUploads: {
    id: string;
    batch_id: string;
    storage_path: string;
    corpus_seq: number | null;
    status: string;
    is_trashed?: boolean;
  }[]
) {
  const publishedUploads = allUploads.filter((u) => u.status !== 'failed' && !u.is_trashed);
  const failedCount = allUploads.length - publishedUploads.length;
  const missingSeqCount = publishedUploads.filter(
    (u) => typeof u.corpus_seq !== 'number' || u.corpus_seq < 1
  ).length;

  try {
    const { data: rpcAudit, error: rpcErr } = await supabaseAdmin.rpc('get_corpus_storage_audit');
    if (!rpcErr && rpcAudit && typeof rpcAudit === 'object') {
      const a = rpcAudit as {
        storage_objects_count?: number;
        missing_from_storage?: { batch_id: string; corpus_seq: number | null; storage_path: string }[];
        orphaned_storage_objects?: { storage_path: string; created_at?: string }[];
      };
      return {
        storageObjectsCount: a.storage_objects_count ?? 0,
        failedCount,
        missingSeqCount,
        missingFromStorage: Array.isArray(a.missing_from_storage) ? a.missing_from_storage : [],
        orphanedStorage: Array.isArray(a.orphaned_storage_objects) ? a.orphaned_storage_objects : [],
      };
    }
  } catch {
    // Fallback to Storage list API below if RPC is not installed yet
  }

  const bucketPaths = await listAllBucketObjects(supabaseAdmin, 'corpus-archives');
  const bucketSet = new Set(bucketPaths);
  const allDbPaths = new Set(allUploads.map((u) => u.storage_path));

  const missingFromStorage = publishedUploads
    .filter((u) => !bucketSet.has(u.storage_path))
    .map((u) => ({
      batch_id: u.batch_id,
      corpus_seq: u.corpus_seq,
      storage_path: u.storage_path,
    }));
  const orphanedStorage = bucketPaths
    .filter((p) => !allDbPaths.has(p))
    .map((p) => ({ storage_path: p }));

  return {
    storageObjectsCount: bucketPaths.length,
    failedCount,
    missingSeqCount,
    missingFromStorage,
    orphanedStorage,
  };
}
