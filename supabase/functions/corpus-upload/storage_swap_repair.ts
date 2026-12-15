import { sha256Hex } from './static_worker.ts';

interface TargetRow {
  id: string;
  batch_id: string;
  uploaded_by: string;
  corpus_seq: number | null;
  original_filename: string;
  storage_path: string;
  file_size_bytes: number;
  sha256: string | null;
}

export interface UnrecoverableRowInfo {
  id: string;
  corpus_seq: number | null;
  batch_id: string;
  original_filename: string;
  storage_path: string;
  file_size_bytes: number;
  sha256: string | null;
}

export interface RepairedSwapEntry {
  id: string;
  corpus_seq: number | null;
  batch_id: string;
  previous_storage_path: string;
  storage_path: string;
  restored_bytes: number;
  found_at: string;
  parked?: boolean;
}

function buildCanonicalPath(ownerId: string, seq: number | null): string | null {
  if (!ownerId || typeof seq !== 'number' || !Number.isInteger(seq) || seq <= 0) return null;
  return `${ownerId}/corpus_${String(seq).padStart(6, '0')}.zip`;
}

function buildCompactParkPath(ownerId: string, batchId: string): string {
  return `${ownerId}/.compact_${batchId}.zip`;
}

/** Downloads misplaced/swapped/parked archives, matches each blob by exact SHA-256, and heals DB+Storage safely. */
export async function repairSwappedAndAuditMissingStorage(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  opts: { minSeq: number; maxSeq: number; dryRun: boolean }
) {
  const rows: TargetRow[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data: rowsRaw, error } = await supabaseAdmin
      .from('corpus_uploads')
      .select('id, batch_id, uploaded_by, corpus_seq, original_filename, storage_path, file_size_bytes, sha256')
      .eq('is_trashed', false)
      .neq('status', 'failed')
      .gte('corpus_seq', opts.minSeq)
      .lte('corpus_seq', opts.maxSeq)
      .order('corpus_seq', { ascending: true })
      .range(offset, offset + 999);

    if (error) {
      throw new Error(error.message || 'Failed querying corpus_uploads range');
    }
    const batch = (rowsRaw || []) as TargetRow[];
    rows.push(...batch);
    if (batch.length < 1000) break;
  }

  const rowsBySha = new Map<string, TargetRow[]>();
  const ownerSet = new Set<string>();
  const pathHolderId = new Map<string, string>();
  for (const r of rows) {
    ownerSet.add(r.uploaded_by);
    if (r.storage_path) pathHolderId.set(r.storage_path, r.id);
    if (typeof r.sha256 === 'string' && r.sha256.length === 64) {
      const k = r.sha256.toLowerCase();
      const list = rowsBySha.get(k) || [];
      list.push(r);
      rowsBySha.set(k, list);
    }
  }

  // If inspecting a subrange, also load all storage_path holders so healthy outside-range files aren't touched
  if (opts.minSeq > 1 || opts.maxSeq < 999999) {
    for (let offset = 0; ; offset += 1000) {
      const { data: holderRaw } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id, storage_path')
        .eq('is_trashed', false)
        .range(offset, offset + 999);
      const holders = (holderRaw || []) as Array<{ id: string; storage_path?: string }>;
      for (const h of holders) {
        if (h.storage_path && !pathHolderId.has(h.storage_path)) {
          pathHolderId.set(h.storage_path, h.id);
        }
      }
      if (holders.length < 1000) break;
    }
  }

  const objByName = new Map<string, { name: string; size: number | null }>();
  const stagingBySize = new Map<number, string[]>();
  for (const ownerId of ownerSet) {
    let offset = 0;
    while (true) {
      const { data: listed } = await supabaseAdmin.storage
        .from('corpus-archives')
        .list(ownerId, { limit: 1000, offset });
      const items = (listed || []) as Array<{ name?: string; metadata?: { size?: number } }>;
      for (const it of items) {
        if (!it?.name || it.name === '.emptyFolderPlaceholder') continue;
        const fullName = `${ownerId}/${it.name}`;
        const sz = typeof it.metadata?.size === 'number' ? it.metadata.size : Number(it.metadata?.size);
        const normSz = Number.isFinite(sz) ? sz : null;
        objByName.set(fullName, { name: fullName, size: normSz });
        if (it.name.startsWith('.staging_') && normSz !== null) {
          const list = stagingBySize.get(normSz) || [];
          list.push(fullName);
          stagingBySize.set(normSz, list);
        }
      }
      if (items.length < 1000) break;
      offset += 1000;
    }
  }

  const problemRows: TargetRow[] = [];
  const candidatePool = new Set<string>();
  const missingSizes = new Set<number>();

  for (const r of rows) {
    const obj = objByName.get(r.storage_path);
    const missingBlob = !obj;
    const sizeMismatch = Boolean(obj && obj.size !== null && obj.size !== r.file_size_bytes);
    const isParkedCompact = r.storage_path.includes('/.compact_');
    if (missingBlob || sizeMismatch || isParkedCompact) {
      problemRows.push(r);
      if (obj) candidatePool.add(obj.name);
      const canonical = buildCanonicalPath(r.uploaded_by, r.corpus_seq);
      const canonicalHolder = canonical ? pathHolderId.get(canonical) : undefined;
      if (canonical && objByName.has(canonical) && (!canonicalHolder || canonicalHolder === r.id)) {
        candidatePool.add(canonical);
      }
      missingSizes.add(r.file_size_bytes);
      for (const stPath of stagingBySize.get(r.file_size_bytes) || []) {
        candidatePool.add(stPath);
      }
    }
  }

  for (const [objPath, obj] of objByName.entries()) {
    const base = objPath.slice(objPath.lastIndexOf('/') + 1);
    if (base.startsWith('.compact_')) {
      candidatePool.add(objPath);
    } else if (base.startsWith('corpus_') && !pathHolderId.has(objPath)) {
      candidatePool.add(objPath);
    } else if (base.startsWith('.staging_') && obj.size !== null && missingSizes.has(obj.size)) {
      candidatePool.add(objPath);
    }
  }

  const missingShas = Array.from(
    new Set(
      problemRows
        .map((r) => r.sha256?.toLowerCase())
        .filter((s): s is string => typeof s === 'string' && s.length === 64)
    )
  );
  if (missingShas.length > 0) {
    for (let i = 0; i < missingShas.length; i += 40) {
      const { data: donors } = await supabaseAdmin
        .from('corpus_uploads')
        .select('storage_path, sha256')
        .in('sha256', missingShas.slice(i, i + 40));
      for (const d of (donors || []) as Array<{ storage_path?: string; sha256?: string }>) {
        if (d.storage_path && objByName.has(d.storage_path)) candidatePool.add(d.storage_path);
      }
    }
  }

  const problemIds = new Set(problemRows.map((r) => r.id));
  const blobByTargetId = new Map<string, { bytes: Uint8Array; sha: string; foundAt: string }>();
  const candidates = Array.from(candidatePool);
  for (let i = 0; i < candidates.length; i += 8) {
    await Promise.all(
      candidates.slice(i, i + 8).map(async (candPath) => {
        const { data: blob, error: dlErr } = await supabaseAdmin.storage
          .from('corpus-archives')
          .download(candPath);
        if (dlErr || !blob) return;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const sha = (await sha256Hex(bytes)).toLowerCase();
        for (const matched of rowsBySha.get(sha) || []) {
          if (problemIds.has(matched.id) && !blobByTargetId.has(matched.id)) {
            blobByTargetId.set(matched.id, { bytes, sha, foundAt: candPath });
          }
        }
      })
    );
  }

  const repaired: RepairedSwapEntry[] = [];
  const stillMissing: UnrecoverableRowInfo[] = [];
  const staleCompactCandidates = new Set<string>();

  for (const r of problemRows) {
    const hit = blobByTargetId.get(r.id);
    const canonicalPath = buildCanonicalPath(r.uploaded_by, r.corpus_seq);
    if (!hit || !canonicalPath) {
      stillMissing.push({
        id: r.id,
        corpus_seq: r.corpus_seq,
        batch_id: r.batch_id,
        original_filename: r.original_filename,
        storage_path: r.storage_path,
        file_size_bytes: r.file_size_bytes,
        sha256: r.sha256,
      });
      continue;
    }

    // Never overwrite canonicalPath if another active row still points to it (align_serial_storage will unpark after shift)
    const canonicalHolder = pathHolderId.get(canonicalPath);
    const occupiedByOtherRow = Boolean(canonicalHolder && canonicalHolder !== r.id);
    const destPath = occupiedByOtherRow ? buildCompactParkPath(r.uploaded_by, r.batch_id) : canonicalPath;

    if (hit.foundAt.includes('/.compact_') && hit.foundAt !== destPath) staleCompactCandidates.add(hit.foundAt);
    if (r.storage_path.includes('/.compact_') && r.storage_path !== destPath) staleCompactCandidates.add(r.storage_path);

    if (!opts.dryRun) {
      const { error: upErr } = await supabaseAdmin.storage
        .from('corpus-archives')
        .upload(destPath, hit.bytes, { contentType: 'application/zip', upsert: true });
      if (!upErr) {
        const { error: dbErr } = await supabaseAdmin
          .from('corpus_uploads')
          .update({
            storage_path: destPath,
            file_size_bytes: hit.bytes.length,
            sha256: hit.sha,
          })
          .eq('id', r.id);
        if (!dbErr) {
          pathHolderId.set(destPath, r.id);
          if (r.storage_path !== destPath && pathHolderId.get(r.storage_path) === r.id) {
            pathHolderId.delete(r.storage_path);
          }
          repaired.push({
            id: r.id,
            corpus_seq: r.corpus_seq,
            batch_id: r.batch_id,
            previous_storage_path: r.storage_path,
            storage_path: destPath,
            restored_bytes: hit.bytes.length,
            found_at: hit.foundAt,
            ...(occupiedByOtherRow ? { parked: true } : {}),
          });
          continue;
        }
      }
      stillMissing.push({
        id: r.id,
        corpus_seq: r.corpus_seq,
        batch_id: r.batch_id,
        original_filename: r.original_filename,
        storage_path: r.storage_path,
        file_size_bytes: r.file_size_bytes,
        sha256: r.sha256,
      });
    } else {
      repaired.push({
        id: r.id,
        corpus_seq: r.corpus_seq,
        batch_id: r.batch_id,
        previous_storage_path: r.storage_path,
        storage_path: destPath,
        restored_bytes: hit.bytes.length,
        found_at: hit.foundAt,
        ...(occupiedByOtherRow ? { parked: true } : {}),
      });
    }
  }

  const cleanedCompactPaths: string[] = [];
  if (!opts.dryRun && staleCompactCandidates.size > 0) {
    const compactArr = Array.from(staleCompactCandidates);
    const { data: liveRefs } = await supabaseAdmin
      .from('corpus_uploads')
      .select('storage_path')
      .in('storage_path', compactArr);
    const liveRefSet = new Set(
      ((liveRefs || []) as Array<{ storage_path?: string }>).map((x) => x.storage_path || '')
    );
    const safeCompactRemove = compactArr.filter((p) => !liveRefSet.has(p));
    if (safeCompactRemove.length > 0) {
      await supabaseAdmin.storage.from('corpus-archives').remove(safeCompactRemove).catch(() => null);
      cleanedCompactPaths.push(...safeCompactRemove);
    }
  }

  return {
    dry_run: opts.dryRun,
    range: [opts.minSeq, opts.maxSeq],
    checked_rows: rows.length,
    problem_rows_count: problemRows.length,
    candidates_scanned: candidates.length,
    repaired_count: repaired.length,
    repaired,
    cleaned_compact_count: cleanedCompactPaths.length,
    cleaned_compact_paths: cleanedCompactPaths,
    unrecoverable_missing_count: stillMissing.length,
    unrecoverable_ids: stillMissing.map((x) => x.id),
    unrecoverable_missing: stillMissing,
  };
}
