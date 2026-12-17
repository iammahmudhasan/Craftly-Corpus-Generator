import { archiveStorage } from '../_shared/archive_storage.ts';
import { isR12ArchiveBytes, R12_FORMAT_VERSION, screenR12Archive } from './r12_worker.ts';
import { type RouteContext } from './route_context.ts';
import { buildCanonicalSerialStoragePath, finalizeSerialStorageObject, realignNonCanonicalStorageBatch, type SerialStorageTargetRow } from './serial_storage.ts';
import { computeZipContentSha256, screenV21Archive, sha256Hex } from './static_worker.ts';
import { createSupabaseSerialStorageAdapter, runBoundedStorageAlignment } from './storage_adapters.ts';
import { jsonResponse, UUID_REGEX } from './upload_http.ts';

export async function handleFinalizeSerialStorage(ctx: RouteContext): Promise<Response> {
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

  const uploadId = String(bodyParams.upload_id ?? bodyParams.uploadId ?? '').trim();
  const batchId = String(bodyParams.batch_id ?? bodyParams.batchId ?? '').trim();
  const providedSha = String(bodyParams.sha256 ?? '').trim().toLowerCase();
  const providedContentSha = String(bodyParams.content_sha256 ?? bodyParams.contentSha256 ?? '').trim().toLowerCase();
  const autoDrain = bodyParams.auto_drain === true;
  if (!uploadId && !batchId) {
    return jsonResponse({ error: 'Provide upload_id or batch_id.' }, 400);
  }

  let targetQuery = supabaseAdmin
    .from('corpus_uploads')
    .select('id, uploaded_by, corpus_seq, storage_path, status, sha256, content_sha256, file_size_bytes')
    .limit(1);
  if (uploadId) {
    if (!UUID_REGEX.test(uploadId)) {
      return jsonResponse({ error: 'Invalid upload_id UUID.' }, 400);
    }
    targetQuery = targetQuery.eq('id', uploadId);
  } else {
    if (!UUID_REGEX.test(batchId)) {
      return jsonResponse({ error: 'Invalid batch_id UUID.' }, 400);
    }
    targetQuery = targetQuery.eq('batch_id', batchId);
  }

  const { data: targetRow, error: targetErr } = await targetQuery.maybeSingle();
  if (targetErr) {
    return jsonResponse({ error: targetErr.message }, 500);
  }
  if (!targetRow) {
    return jsonResponse({ error: 'Corpus upload record not found.' }, 404);
  }
  if (!caller.isAdmin && String(targetRow.uploaded_by || '').toLowerCase() !== caller.userId.toLowerCase()) {
    return jsonResponse({ error: 'Forbidden: you can only finalize your own upload.' }, 403);
  }

  if (!targetRow.sha256 && /^[a-f0-9]{64}$/.test(providedSha)) {
    await supabaseAdmin
      .from('corpus_uploads')
      .update({ sha256: providedSha })
      .eq('id', targetRow.id)
      .is('sha256', null);
  }

  if (!targetRow.content_sha256 && /^[a-f0-9]{64}$/.test(providedContentSha)) {
    await supabaseAdmin
      .from('corpus_uploads')
      .update({ content_sha256: providedContentSha })
      .eq('id', targetRow.id)
      .is('content_sha256', null);
  }

  const adapter = createSupabaseSerialStorageAdapter(supabaseAdmin);
  let result = await finalizeSerialStorageObject(adapter, String(targetRow.id));

  // Collision self-heal: if target canonical slot was occupied or drift remains, heal bounded batch automatically
  if (!result.ok || autoDrain) {
    if (caller.isAdmin) {
      const healSummary = await runBoundedStorageAlignment(supabaseAdmin, {
        limit: result.ok ? 10 : 25,
        dryRun: false,
        includeTrashed: false,
      }).catch(() => null);
      if (!result.ok) {
        result = await finalizeSerialStorageObject(adapter, String(targetRow.id));
      } else if (healSummary) {
        result.auto_aligned = healSummary.renamed;
      }
    } else {
      const { data: ownRows } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id, batch_id, uploaded_by, corpus_seq, original_filename, storage_path, status, is_trashed')
        .eq('uploaded_by', caller.userId)
        .eq('is_trashed', false)
        .neq('status', 'failed')
        .not('corpus_seq', 'is', null)
        .order('corpus_seq', { ascending: false })
        .limit(25);
      const ownDrifted = ((ownRows ?? []) as SerialStorageTargetRow[]).filter((row) => {
        const expected = buildCanonicalSerialStoragePath(row.uploaded_by, row.corpus_seq);
        return Boolean(expected && row.storage_path !== expected);
      });
      if (ownDrifted.length > 0) {
        await realignNonCanonicalStorageBatch(adapter, ownDrifted.slice(0, 10), {
          dryRun: false,
          concurrency: 4,
        }).catch(() => null);
        if (!result.ok) {
          result = await finalizeSerialStorageObject(adapter, String(targetRow.id));
        }
      }
    }
  }

  // Auto-populate missing SHA-256 & index newly finalized V21 upload (<= 4 MiB guard)
  const finalPath = result.storage_path || String(targetRow.storage_path || '');
  const shouldComputeSha =
    result.ok &&
    (!targetRow.sha256 || !targetRow.content_sha256) &&
    (!/^[a-f0-9]{64}$/.test(providedSha) || !/^[a-f0-9]{64}$/.test(providedContentSha)) &&
    finalPath &&
    Number(targetRow.file_size_bytes || 0) <= 10 * 1024 * 1024;
  const shouldBaselineIndex =
    result.ok &&
    bodyParams.reconcile !== false &&
    finalPath &&
    Number(targetRow.file_size_bytes || 0) > 0 &&
    Number(targetRow.file_size_bytes || 0) <= 6 * 1024 * 1024;

  if (shouldComputeSha || shouldBaselineIndex) {
    try {
      const { data: fullMeta } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id, batch_id, uploaded_by, original_filename, dataset_name, model_version, corpus_seq, sha256, content_sha256')
        .eq('id', targetRow.id)
        .maybeSingle();

      const { data: blob } = await archiveStorage(supabaseAdmin).download(finalPath);
      if (blob) {
        const rawBytes = new Uint8Array(await blob.arrayBuffer());
        if (!targetRow.sha256 && !/^[a-f0-9]{64}$/.test(providedSha)) {
          const digest = await sha256Hex(rawBytes);
          await supabaseAdmin
            .from('corpus_uploads')
            .update({ sha256: digest })
            .eq('id', targetRow.id)
            .is('sha256', null);
        }
        if (!targetRow.content_sha256 && !/^[a-f0-9]{64}$/.test(providedContentSha)) {
          const contentDigest = await computeZipContentSha256(rawBytes, 10 * 1024 * 1024);
          if (contentDigest) {
            await supabaseAdmin
              .from('corpus_uploads')
              .update({ content_sha256: contentDigest })
              .eq('id', targetRow.id)
              .is('content_sha256', null);
          }
        }
        if (shouldBaselineIndex && fullMeta) {
          try {
            const isR12 = await isR12ArchiveBytes(rawBytes, 6 * 1024 * 1024);
            const screened = isR12
              ? await screenR12Archive(rawBytes, 6 * 1024 * 1024)
              : await screenV21Archive(rawBytes, 6 * 1024 * 1024, {
                  buildRepairedZip: false,
                });
            await supabaseAdmin.rpc('commit_screened_corpus_batch', {
              p_payload: {
                batch_id: screened.batch_id,
                upload_batch_uuid: fullMeta.batch_id,
                published_corpus_seq: fullMeta.corpus_seq,
                source_sha256: screened.source_sha256,
                candidate_sha256: screened.candidate_sha256,
                projection_hash: screened.projection_hash,
                mode: 'baseline',
                uploaded_by: fullMeta.uploaded_by,
                original_filename: fullMeta.original_filename,
                dataset_name: fullMeta.dataset_name,
                model_version: fullMeta.model_version,
                storage_path: finalPath,
                original_storage_path: finalPath,
                candidate_storage_path: finalPath,
                file_size_bytes: rawBytes.length,
                ...(isR12 ? { format_version: R12_FORMAT_VERSION, r12_summary: (screened as { summary?: unknown }).summary } : {}),
                case_count: screened.case_count,
                role_row_count: screened.role_row_count,
                events: screened.events,
                cases: screened.cases,
                role_pairs: screened.role_pairs,
              },
            });
            result.indexed = true;
          } catch {
            // Non-V21 or complex archives wait for bounded reconcile
          }
        }
      }
    } catch {
      // Non-fatal: backfill endpoint can fill missed hashes/index later
    }
  }

  if (!result.ok) {
    return jsonResponse(result, 500);
  }
  return jsonResponse(result, 200);
}
