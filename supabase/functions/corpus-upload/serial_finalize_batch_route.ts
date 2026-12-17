import { type RouteContext } from './route_context.ts';
import { buildCanonicalSerialStoragePath, realignNonCanonicalStorageBatch, type SerialStorageTargetRow } from './serial_storage.ts';
import { createSupabaseSerialStorageAdapter } from './storage_adapters.ts';
import { jsonResponse, UUID_REGEX } from './upload_http.ts';

export async function handleFinalizeSerialStorageBatch(ctx: RouteContext): Promise<Response> {
  const { req, caller, supabaseAdmin } = ctx;
  if (req.method !== 'POST') {
    return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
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

  const rawItems = Array.isArray(bodyParams.items)
    ? (bodyParams.items as Record<string, unknown>[])
    : Array.isArray(bodyParams.upload_ids)
      ? (bodyParams.upload_ids as unknown[]).map((id) => ({ upload_id: id }))
      : [];

  const uploadIds = Array.from(
    new Set(
      rawItems
        .map((it) => String((it as Record<string, unknown>)?.upload_id ?? (it as Record<string, unknown>)?.uploadId ?? '').trim())
        .filter((id) => UUID_REGEX.test(id))
    )
  ).slice(0, 100);

  if (uploadIds.length === 0) {
    return jsonResponse({ error: 'Provide at least one valid upload_id.' }, 400);
  }

  const { data: rows, error: fetchErr } = await supabaseAdmin
    .from('corpus_uploads')
    .select('id, batch_id, uploaded_by, corpus_seq, original_filename, storage_path, status, is_trashed, file_size_bytes')
    .in('id', uploadIds);

  if (fetchErr) {
    return jsonResponse({ error: fetchErr.message }, 500);
  }

  const eligibleRows = ((rows ?? []) as SerialStorageTargetRow[]).filter(
    (r) =>
      (caller.isAdmin || String(r.uploaded_by || '').toLowerCase() === caller.userId.toLowerCase()) &&
      r.status !== 'failed' &&
      !r.is_trashed &&
      typeof r.corpus_seq === 'number' &&
      r.corpus_seq > 0
  );

  const moveSuccesses: { upload_id: string; new_path: string; expected_old_path: string; corpus_seq: number | null }[] = [];
  const alreadyCanonicalResults: { upload_id: string; ok: boolean; storage_path: string; corpus_seq: number | null }[] = [];
  const fallbackIds: string[] = [];

  const MOVE_CONCURRENCY = Math.min(10, Math.max(eligibleRows.length, 1));
  let cursor = 0;
  await Promise.all(
    Array.from({ length: MOVE_CONCURRENCY }, async () => {
      while (cursor < eligibleRows.length) {
        const row = eligibleRows[cursor++];
        if (!row) continue;
        const canonicalPath = buildCanonicalSerialStoragePath(row.uploaded_by, row.corpus_seq);
        if (!canonicalPath) continue;
        if (row.storage_path === canonicalPath) {
          alreadyCanonicalResults.push({
            upload_id: row.id,
            ok: true,
            storage_path: canonicalPath,
            corpus_seq: row.corpus_seq,
          });
          continue;
        }
        const { error: moveErr } = await supabaseAdmin.storage
          .from('corpus-archives')
          .move(row.storage_path, canonicalPath);
        if (!moveErr) {
          moveSuccesses.push({
            upload_id: row.id,
            new_path: canonicalPath,
            expected_old_path: row.storage_path,
            corpus_seq: row.corpus_seq,
          });
        } else {
          fallbackIds.push(row.id);
        }
      }
    })
  );

  const results: { upload_id: string; ok: boolean; storage_path?: string; corpus_seq?: number | null; error?: string }[] = [
    ...alreadyCanonicalResults,
  ];

  if (moveSuccesses.length > 0) {
    const { error: batchDbErr } = await supabaseAdmin.rpc('update_corpus_serial_storage_paths_batch', {
      p_updates: moveSuccesses.map((m) => ({
        upload_id: m.upload_id,
        new_path: m.new_path,
        expected_old_path: m.expected_old_path,
      })),
    });
    if (batchDbErr) {
      // Roll back storage moves cleanly if batch DB update fails
      await Promise.all(
        moveSuccesses.map((m) =>
          supabaseAdmin.storage.from('corpus-archives').move(m.new_path, m.expected_old_path).catch(() => {})
        )
      );
      for (const m of moveSuccesses) {
        results.push({ upload_id: m.upload_id, ok: false, error: batchDbErr.message });
      }
    } else {
      // The batch RPC silently skips rows that fail its checks (it only returns a count),
      // so confirm each row now points at its new path before reporting success.
      const { data: afterRows, error: afterErr } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id, storage_path')
        .in('id', moveSuccesses.map((m) => m.upload_id));
      const pathAfter = new Map<string, string | null>(
        ((afterRows ?? []) as { id: string; storage_path: string | null }[]).map((r) => [r.id, r.storage_path])
      );
      for (const m of moveSuccesses) {
        const persisted = !afterErr && pathAfter.get(m.upload_id) === m.new_path;
        if (persisted) {
          results.push({
            upload_id: m.upload_id,
            ok: true,
            storage_path: m.new_path,
            corpus_seq: m.corpus_seq,
          });
          continue;
        }
        if (!afterErr && pathAfter.get(m.upload_id) === m.expected_old_path) {
          // DB still references the old path: put the object back where the row expects it.
          await supabaseAdmin.storage
            .from('corpus-archives')
            .move(m.new_path, m.expected_old_path)
            .catch(() => {});
        }
        results.push({
          upload_id: m.upload_id,
          ok: false,
          error: afterErr
            ? `Could not confirm storage_path update: ${afterErr.message}`
            : 'Database did not accept the canonical storage_path; storage move reverted.',
        });
      }
    }
  }

  if (fallbackIds.length > 0) {
    const adapter = createSupabaseSerialStorageAdapter(supabaseAdmin);
    const fallbackRows = eligibleRows.filter((r) => fallbackIds.includes(r.id));
    const alignRes = await realignNonCanonicalStorageBatch(adapter, fallbackRows, {
      dryRun: false,
      concurrency: 4,
    });
    for (const r of alignRes.results) {
      if (r) {
        results.push({
          upload_id: r.id,
          ok: r.ok,
          storage_path: r.storage_path,
          corpus_seq: r.corpus_seq,
          error: r.error,
        });
      }
    }
  }

  return jsonResponse(
    {
      ok: results.every((r) => r.ok),
      finalized_count: results.filter((r) => r.ok).length,
      results,
    },
    200
  );
}
