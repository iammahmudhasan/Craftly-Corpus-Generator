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

/** Downloads misplaced/swapped archives in a seq range, matches each blob by exact SHA-256, and heals DB+Storage. */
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
      .is('trashed_at', null)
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
  for (const r of rows) {
    ownerSet.add(r.uploaded_by);
    if (typeof r.sha256 === 'string' && r.sha256.length === 64) {
      const k = r.sha256.toLowerCase();
      const list = rowsBySha.get(k) || [];
      list.push(r);
      rowsBySha.set(k, list);
    }
  }

  // List storage objects across owners to find missing paths & size-matched staging/swap blobs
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

  const missingInStorage: Array<{ corpus_seq: number | null; batch_id: string; original_filename: string; storage_path: string; file_size_bytes: number }> = [];
  const candidatePool = new Set<string>();
  const mismatchedRows: TargetRow[] = [];

  for (const r of rows) {
    const obj = objByName.get(r.storage_path);
    for (const stPath of stagingBySize.get(r.file_size_bytes) || []) {
      if (!obj || obj.size !== r.file_size_bytes) {
        candidatePool.add(stPath);
      }
    }
    if (!obj) {
      missingInStorage.push({
        corpus_seq: r.corpus_seq,
        batch_id: r.batch_id,
        original_filename: r.original_filename,
        storage_path: r.storage_path,
        file_size_bytes: r.file_size_bytes,
      });
      continue;
    }
    if (obj.size !== null && obj.size !== r.file_size_bytes) {
      mismatchedRows.push(r);
      candidatePool.add(r.storage_path);
    }
  }

  const missingShas = Array.from(
    new Set(
      missingInStorage
        .map((m) => rows.find((r) => r.batch_id === m.batch_id)?.sha256?.toLowerCase())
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
        if (d.storage_path && !d.storage_path.includes('/.staging_')) {
          candidatePool.add(d.storage_path);
        }
      }
    }
  }

  // Download only candidate swapped/staging/donor blobs, verify SHA-256 against rowsBySha
  const blobByTargetId = new Map<string, { bytes: Uint8Array; sha: string; foundAt: string }>();
  const candidates = Array.from(candidatePool);
  for (let i = 0; i < candidates.length; i += 6) {
    await Promise.all(
      candidates.slice(i, i + 6).map(async (candPath) => {
        const { data: blob, error: dlErr } = await supabaseAdmin.storage.from('corpus-archives').download(candPath);
        if (dlErr || !blob) return;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const sha = (await sha256Hex(bytes)).toLowerCase();
        for (const matched of rowsBySha.get(sha) || []) {
          if (!blobByTargetId.has(matched.id)) {
            blobByTargetId.set(matched.id, { bytes, sha, foundAt: candPath });
          }
        }
      })
    );
  }

  const repaired: Array<{ corpus_seq: number | null; batch_id: string; storage_path: string; restored_bytes: number; found_at: string }> = [];
  const stillMissing: typeof missingInStorage = [];

  for (const r of mismatchedRows) {
    const hit = blobByTargetId.get(r.id);
    if (!hit) continue;
    if (!opts.dryRun) {
      const { error: upErr } = await supabaseAdmin.storage
        .from('corpus-archives')
        .upload(r.storage_path, hit.bytes, { contentType: 'application/zip', upsert: true });
      if (!upErr) {
        await supabaseAdmin
          .from('corpus_uploads')
          .update({ file_size_bytes: hit.bytes.length, sha256: hit.sha })
          .eq('id', r.id);
        repaired.push({
          corpus_seq: r.corpus_seq,
          batch_id: r.batch_id,
          storage_path: r.storage_path,
          restored_bytes: hit.bytes.length,
          found_at: hit.foundAt,
        });
      }
    } else {
      repaired.push({
        corpus_seq: r.corpus_seq,
        batch_id: r.batch_id,
        storage_path: r.storage_path,
        restored_bytes: hit.bytes.length,
        found_at: hit.foundAt,
      });
    }
  }

  for (let i = 0; i < missingInStorage.length; i += 6) {
    await Promise.all(
      missingInStorage.slice(i, i + 6).map(async (m) => {
        const row = rows.find((r) => r.batch_id === m.batch_id);
        const hit = row ? blobByTargetId.get(row.id) : undefined;
        if (hit && row && typeof row.corpus_seq === 'number' && row.corpus_seq > 0) {
          const canonicalPath = `${row.uploaded_by}/corpus_${String(row.corpus_seq).padStart(6, '0')}.zip`;
          if (!opts.dryRun) {
            const { error: upErr } = await supabaseAdmin.storage
              .from('corpus-archives')
              .upload(canonicalPath, hit.bytes, { contentType: 'application/zip', upsert: true });
            if (!upErr) {
              await supabaseAdmin
                .from('corpus_uploads')
                .update({ storage_path: canonicalPath, file_size_bytes: hit.bytes.length, sha256: hit.sha })
                .eq('id', row.id);
              repaired.push({
                corpus_seq: row.corpus_seq,
                batch_id: row.batch_id,
                storage_path: canonicalPath,
                restored_bytes: hit.bytes.length,
                found_at: hit.foundAt,
              });
              return;
            }
          } else {
            repaired.push({
              corpus_seq: row.corpus_seq,
              batch_id: row.batch_id,
              storage_path: canonicalPath,
              restored_bytes: hit.bytes.length,
              found_at: hit.foundAt,
            });
            return;
          }
        }
        stillMissing.push(m);
      })
    );
  }

  return {
    dry_run: opts.dryRun,
    range: [opts.minSeq, opts.maxSeq],
    checked_rows: rows.length,
    repaired_count: repaired.length,
    repaired,
    unrecoverable_missing_count: stillMissing.length,
    unrecoverable_missing: stillMissing,
  };
}
