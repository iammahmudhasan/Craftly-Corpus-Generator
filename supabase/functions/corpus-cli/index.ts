import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { handleTrainingAction } from './training.ts';
import { archiveStorage } from '../_shared/archive_storage.ts';
import { withEdgeErrorLog } from '../_shared/edge_errors.ts';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

async function sha256BytesHex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = new Uint8Array(data);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(rawKey: string): Promise<string> {
  return sha256BytesHex(new TextEncoder().encode(rawKey));
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CORPUS_UPLOAD_SELECT_FIELDS =
  'id, corpus_seq, batch_id, storage_path, sha256, original_filename, dataset_name, model_version, file_size_bytes, status, created_at';

function isSafeStoragePath(storagePath: unknown): storagePath is string {
  if (typeof storagePath !== 'string') return false;
  const trimmed = storagePath.trim();
  if (!trimmed || trimmed.startsWith('/') || /(^|\/)\.\.(\/|$)/.test(trimmed)) {
    return false;
  }
  return trimmed.includes('/') && trimmed.toLowerCase().endsWith('.zip');
}

function formatSerialFilename(seq: number | null | undefined): string | null {
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq <= 0) {
    return null;
  }
  return `corpus_${String(seq).padStart(6, '0')}.zip`;
}

interface DecodedCliCursor {
  s: number;
  o?: 'asc' | 'desc';
  t?: string;
  i?: string;
}

function encodeCursor(
  seq: number,
  order: 'asc' | 'desc',
  createdAt?: string,
  id?: string
): string {
  const payload = JSON.stringify({
    s: seq,
    ...(createdAt && id ? { t: createdAt, i: id } : {}),
    o: order,
  });
  const bytes = new TextEncoder().encode(payload);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeCursor(raw: string): DecodedCliCursor | null {
  if (/^\d+$/.test(raw)) {
    const num = Number(raw);
    if (Number.isSafeInteger(num) && num >= 0) {
      return { s: num };
    }
    return null;
  }
  try {
    const padded = raw.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((raw.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let idx = 0; idx < binary.length; idx++) {
      bytes[idx] = binary.charCodeAt(idx);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      s?: unknown;
      o?: unknown;
      t?: unknown;
      i?: unknown;
    };
    if (
      typeof parsed.s !== 'number' ||
      !Number.isSafeInteger(parsed.s) ||
      parsed.s < 0 ||
      (parsed.o !== 'asc' && parsed.o !== 'desc')
    ) {
      return null;
    }
    if (parsed.t !== undefined || parsed.i !== undefined) {
      if (
        typeof parsed.t !== 'string' ||
        Number.isNaN(Date.parse(parsed.t)) ||
        typeof parsed.i !== 'string' ||
        !UUID_REGEX.test(parsed.i)
      ) {
        return null;
      }
      return { s: parsed.s, o: parsed.o, t: parsed.t, i: parsed.i };
    }
    return { s: parsed.s, o: parsed.o };
  } catch {
    return null;
  }
}

async function ensurePublishedSeqsAssigned(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): Promise<void> {
  try {
    const { error } = await supabaseAdmin.rpc('repair_corpus_upload_sequences');
    if (!error) return;
  } catch {
    // Fallback below when RPC is not installed yet
  }

  const allRows: { id: string; corpus_seq: number | null }[] = [];
  let from = 0;
  while (true) {
    const { data: chunk, error: chunkErr } = await supabaseAdmin
      .from('corpus_uploads')
      .select('id, corpus_seq')
      .neq('status', 'failed')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + 999);
    if (chunkErr) return;
    const list = (chunk ?? []) as { id: string; corpus_seq: number | null }[];
    allRows.push(...list);
    if (list.length < 1000) break;
    from += 1000;
  }

  const seenSeq = new Set<number>();
  let maxSeq = 0;
  const rowsToAssign: { id: string }[] = [];
  for (const r of allRows) {
    if (typeof r.corpus_seq === 'number' && Number.isInteger(r.corpus_seq) && r.corpus_seq >= 1) {
      if (r.corpus_seq > maxSeq) maxSeq = r.corpus_seq;
      if (!seenSeq.has(r.corpus_seq)) {
        seenSeq.add(r.corpus_seq);
        continue;
      }
    }
    rowsToAssign.push(r);
  }
  for (const r of rowsToAssign) {
    maxSeq += 1;
    await supabaseAdmin.from('corpus_uploads').update({ corpus_seq: maxSeq }).eq('id', r.id);
  }
}

Deno.serve(withEdgeErrorLog('corpus-cli', async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed. Use GET.' }, 405);
  }

  try {
    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!token || !token.startsWith('cfk_')) {
      return jsonResponse(
        { error: 'Invalid or missing CLI API key. Expected Bearer cfk_...' },
        401
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse(
        { error: 'Server missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' },
        500
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const keyHash = await sha256Hex(token);

    const { data: keyRecord, error: keyError } = await supabaseAdmin
      .from('cli_api_keys')
      .select('id, name, created_by, is_active, expires_at, scope')
      .eq('key_hash', keyHash)
      .maybeSingle();

    if (keyError || !keyRecord || !keyRecord.is_active) {
      return jsonResponse({ error: 'Unauthorized or revoked CLI API key' }, 401);
    }

    if (keyRecord.expires_at && new Date(keyRecord.expires_at).getTime() < Date.now()) {
      return jsonResponse({ error: 'CLI API key has expired' }, 401);
    }

    // Upload-only contributor keys may only upload through corpus-upload.
    if ((keyRecord.scope ?? 'admin') !== 'admin') {
      return jsonResponse({ code: 'upload_only_key', error: 'This CLI key can only upload. Reading the corpus needs an admin key.' }, 403);
    }
    const archiveAudit = { actor: keyRecord.created_by as string, source: 'corpus-cli' };

    const { data: ownerProfile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id, role')
      .eq('id', keyRecord.created_by)
      .maybeSingle();

    if (profileError) {
      console.error('[corpus-cli] Owner profile lookup error:', profileError);
      return jsonResponse({ error: 'Failed to verify CLI key permissions.' }, 500);
    }
    if (String(ownerProfile?.role || '').trim().toLowerCase() !== 'admin') {
      return jsonResponse({ error: 'Forbidden: CLI key creator must hold admin role.' }, 403);
    }

    // Update last_used_at without blocking on non-critical tracking failures
    await supabaseAdmin
      .from('cli_api_keys')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', keyRecord.id);

    const url = new URL(req.url);
    const action = (url.searchParams.get('action') || 'latest').toLowerCase();
    const batchId = url.searchParams.get('batch_id')?.trim();
    const datasetName = url.searchParams.get('dataset')?.trim();
    const expiresIn = Math.min(
      Math.max(Number(url.searchParams.get('ttl') || '120') || 120, 30),
      900
    );

    if (action === 'list') {
      const limitParam = url.searchParams.get('limit');
      const offsetParam = url.searchParams.get('offset');
      const cursorParam = url.searchParams.get('cursor')?.trim() || null;
      const orderParam = url.searchParams.get('order')?.trim().toLowerCase() || null;
      const sinceParam = url.searchParams.get('since')?.trim() || null;

      const limit = Math.min(Math.max(Number(limitParam || '50') || 50, 1), 500);

      if (orderParam !== null && orderParam !== 'asc' && orderParam !== 'desc') {
        return jsonResponse({ error: 'Invalid order parameter. Use asc or desc.' }, 400);
      }

      const decodedCursor = cursorParam ? decodeCursor(cursorParam) : null;
      if (cursorParam && !decodedCursor) {
        return jsonResponse({ error: 'Invalid pagination cursor.' }, 400);
      }

      if (decodedCursor && decodedCursor.o && orderParam && decodedCursor.o !== orderParam) {
        return jsonResponse(
          { error: 'Order parameter does not match pagination cursor.' },
          400
        );
      }

      const sortOrder: 'asc' | 'desc' =
        decodedCursor?.o ?? (orderParam === 'desc' ? 'desc' : 'asc');
      const ascending = sortOrder === 'asc';

      let parsedOffset = 0;
      if (!decodedCursor && offsetParam !== null) {
        const numericOffset = Number(offsetParam);
        if (!Number.isInteger(numericOffset) || numericOffset < 0) {
          return jsonResponse(
            { error: 'Invalid offset parameter. Must be a non-negative integer.' },
            400
          );
        }
        parsedOffset = numericOffset;
      }

      if (sinceParam && Number.isNaN(Date.parse(sinceParam))) {
        return jsonResponse({ error: 'Invalid since timestamp. Use ISO-8601 format.' }, 400);
      }

      const { count: unnumberedCount } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id', { count: 'exact', head: true })
        .eq('is_trashed', false)
        .neq('status', 'failed')
        .or('corpus_seq.is.null,corpus_seq.lt.1');
      if (typeof unnumberedCount === 'number' && unnumberedCount > 0) {
        await ensurePublishedSeqsAssigned(supabaseAdmin);
      }

      let countQuery = supabaseAdmin
        .from('corpus_uploads')
        .select('id', { count: 'exact', head: true })
        .eq('is_trashed', false)
        .neq('status', 'failed')
        .not('corpus_seq', 'is', null)
        .gte('corpus_seq', 1);
      if (datasetName) {
        countQuery = countQuery.eq('dataset_name', datasetName);
      }
      if (sinceParam) {
        countQuery = countQuery.gte('created_at', sinceParam);
      }

      const { count: totalCount, error: countError } = await countQuery;
      if (countError) {
        return jsonResponse({ error: countError.message }, 500);
      }

      let listQuery = supabaseAdmin
        .from('corpus_uploads')
        .select(CORPUS_UPLOAD_SELECT_FIELDS)
        .eq('is_trashed', false)
        .neq('status', 'failed')
        .not('corpus_seq', 'is', null)
        .gte('corpus_seq', 1)
        .order('corpus_seq', { ascending })
        .order('created_at', { ascending })
        .order('id', { ascending });

      if (datasetName) {
        listQuery = listQuery.eq('dataset_name', datasetName);
      }
      if (sinceParam) {
        listQuery = listQuery.gte('created_at', sinceParam);
      }

      if (decodedCursor) {
        if (decodedCursor.t && decodedCursor.i) {
          const op = ascending ? 'gt' : 'lt';
          const tQuoted = JSON.stringify(decodedCursor.t);
          const iQuoted = JSON.stringify(decodedCursor.i);
          listQuery = listQuery.or(
            `corpus_seq.${op}.${decodedCursor.s},and(corpus_seq.eq.${decodedCursor.s},created_at.${op}.${tQuoted}),and(corpus_seq.eq.${decodedCursor.s},created_at.eq.${tQuoted},id.${op}.${iQuoted})`
          );
        } else {
          listQuery = ascending
            ? listQuery.gt('corpus_seq', decodedCursor.s)
            : listQuery.lt('corpus_seq', decodedCursor.s);
        }
        listQuery = listQuery.limit(limit + 1);
      } else {
        listQuery = listQuery.range(parsedOffset, parsedOffset + limit);
      }

      const { data: archives, error: listError } = await listQuery;
      if (listError) {
        return jsonResponse({ error: listError.message }, 500);
      }

      const fetched = archives ?? [];
      const hasMore = fetched.length > limit;
      const pageRows = hasMore ? fetched.slice(0, limit) : fetched;
      const lastRow = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;
      const endCursor =
        lastRow && typeof lastRow.corpus_seq === 'number'
          ? encodeCursor(lastRow.corpus_seq, sortOrder, lastRow.created_at, lastRow.id)
          : null;
      const nextCursor = hasMore ? endCursor : null;

      const rows = pageRows.map((row) => {
        const seq = typeof row.corpus_seq === 'number' ? row.corpus_seq : null;
        return {
          id: row.id,
          corpus_seq: seq,
          filename: formatSerialFilename(seq),
          batch_id: row.batch_id,
          sha256: typeof row.sha256 === 'string' ? row.sha256 : null,
          original_filename: row.original_filename,
          dataset_name: row.dataset_name,
          model_version: row.model_version,
          file_size_bytes: row.file_size_bytes,
          status: row.status,
          created_at: row.created_at,
        };
      });

      return jsonResponse({
        count: rows.length,
        total_count: typeof totalCount === 'number' ? totalCount : rows.length,
        limit,
        offset: decodedCursor ? null : parsedOffset,
        order: sortOrder,
        has_more: hasMore,
        next_cursor: nextCursor,
        end_cursor: endCursor,
        next_offset: !decodedCursor && hasMore ? parsedOffset + rows.length : null,
        archives: rows,
      });
    }

    const trainingResponse = await handleTrainingAction(action, url, supabaseAdmin, expiresIn, corsHeaders, archiveAudit);
    if (trainingResponse) return trainingResponse;

    let archiveQuery = supabaseAdmin
      .from('corpus_uploads')
      .select(CORPUS_UPLOAD_SELECT_FIELDS)
      .eq('is_trashed', false)
      .neq('status', 'failed')
      .not('corpus_seq', 'is', null)
      .gte('corpus_seq', 1);

    if (action === 'download') {
      const seqParam = url.searchParams.get('seq')?.trim();
      if (seqParam && /^\d+$/.test(seqParam) && Number(seqParam) >= 1) {
        archiveQuery = archiveQuery.eq('corpus_seq', Number(seqParam));
      } else if (batchId && UUID_REGEX.test(batchId)) {
        // The same batch can be uploaded twice; order so the lowest serial is served first.
        archiveQuery = archiveQuery
          .eq('batch_id', batchId)
          .order('corpus_seq', { ascending: true })
          .limit(10);
      } else {
        return jsonResponse({ error: 'Valid UUID batch_id (or seq) is required for action=download' }, 400);
      }
    } else if (action === 'latest') {
      if (datasetName) {
        archiveQuery = archiveQuery.eq('dataset_name', datasetName);
      }
      archiveQuery = archiveQuery
        .order('corpus_seq', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(1);
    } else {
      return jsonResponse(
        { error: 'Unsupported action. Use latest, list, download, training_exports or training_manifest.' },
        400
      );
    }

    const { data: archiveRows, error: archiveError } = await archiveQuery;
    const matches = (Array.isArray(archiveRows) ? archiveRows : archiveRows ? [archiveRows] : []) as Array<{
      corpus_seq: number | null;
      sha256: string | null;
    }>;
    // Several rows for one batch_id: identical files are served from the lowest serial;
    // different files are ambiguous, so say which serials to request instead of a 500.
    if (matches.length > 1) {
      const shas = new Set(matches.map((m) => m.sha256 ?? ''));
      if (shas.size !== 1 || shas.has('')) {
        return jsonResponse(
          {
            error: 'batch_id matches several different archives; download by seq instead.',
            code: 'ambiguous_batch_id',
            corpus_seqs: matches.map((m) => m.corpus_seq),
          },
          409
        );
      }
    }
    // deno-lint-ignore no-explicit-any
    const archive = (matches[0] ?? null) as any;
    if (archiveError) {
      console.error('[corpus-cli] Archive query error:', archiveError);
      return jsonResponse({ error: 'Failed to retrieve archive metadata.' }, 500);
    }
    if (!archive) {
      return jsonResponse({ error: 'No matching corpus archive found' }, 404);
    }
    if (!isSafeStoragePath(archive.storage_path)) {
      return jsonResponse({ error: 'Invalid archive storage reference.' }, 500);
    }

    const resolvedSeq = typeof archive.corpus_seq === 'number' ? archive.corpus_seq : null;
    let resolvedSha256 =
      typeof archive.sha256 === 'string' && archive.sha256.length === 64
        ? archive.sha256
        : null;

    if (!resolvedSha256) {
      const { data: blobData, error: blobError } = await archiveStorage(supabaseAdmin)
        .download(archive.storage_path);
      if (!blobError && blobData) {
        const buffer = await blobData.arrayBuffer();
        resolvedSha256 = await sha256BytesHex(buffer);
        // Best-effort cache into corpus_uploads.sha256 for fast future list responses
        await supabaseAdmin
          .from('corpus_uploads')
          .update({ sha256: resolvedSha256 })
          .eq('id', archive.id);
      }
    }

    const { data: signedData, error: signedError } = await archiveStorage(supabaseAdmin, archiveAudit)
      .createSignedUrl(archive.storage_path, expiresIn);

    if (signedError || !signedData?.signedUrl) {
      const errObj = signedError as { message?: string; statusCode?: string | number; status?: number } | null;
      const errMsg = errObj?.message || 'Failed to generate signed URL';
      const isMissingObject =
        errObj?.statusCode === 404 ||
        errObj?.statusCode === '404' ||
        errObj?.status === 404 ||
        errMsg.toLowerCase().includes('not found');

      if (isMissingObject) {
        return jsonResponse(
          {
            error: 'Storage archive object not found',
            code: 'storage_object_not_found',
            corpus_seq: resolvedSeq,
            batch_id: archive.batch_id,
          },
          404
        );
      }
      console.error('[corpus-cli] Failed to generate signed URL:', errMsg);
      return jsonResponse({ error: 'Failed to generate signed download URL.' }, 500);
    }

    return jsonResponse({
      corpus_seq: resolvedSeq,
      filename: formatSerialFilename(resolvedSeq),
      batch_id: archive.batch_id,
      sha256: resolvedSha256,
      original_filename: archive.original_filename,
      dataset_name: archive.dataset_name,
      model_version: archive.model_version,
      file_size_bytes: archive.file_size_bytes,
      status: archive.status,
      created_at: archive.created_at,
      expires_in_seconds: expiresIn,
      download_url: signedData.signedUrl,
    });
  } catch (err) {
    console.error('[corpus-cli] Unexpected error:', err);
    return jsonResponse({ error: 'Unexpected server error' }, 500);
  }
}));
