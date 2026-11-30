import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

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

async function sha256Hex(rawKey: string): Promise<string> {
  const bytes = new TextEncoder().encode(rawKey);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function encodeCursor(createdAt: string, id: string, order: 'asc' | 'desc'): string {
  const payload = JSON.stringify({ c: createdAt, i: id, o: order });
  const bytes = new TextEncoder().encode(payload);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeCursor(
  raw: string
): { c: string; i: string; o: 'asc' | 'desc' } | null {
  try {
    const padded = raw.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((raw.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let idx = 0; idx < binary.length; idx++) {
      bytes[idx] = binary.charCodeAt(idx);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      c?: unknown;
      i?: unknown;
      o?: unknown;
    };
    if (
      typeof parsed.c !== 'string' ||
      typeof parsed.i !== 'string' ||
      (parsed.o !== 'asc' && parsed.o !== 'desc') ||
      Number.isNaN(Date.parse(parsed.c))
    ) {
      return null;
    }
    return { c: parsed.c, i: parsed.i, o: parsed.o };
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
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
      .select('id, name, created_by, is_active, expires_at')
      .eq('key_hash', keyHash)
      .maybeSingle();

    if (keyError || !keyRecord || !keyRecord.is_active) {
      return jsonResponse({ error: 'Unauthorized or revoked CLI API key' }, 401);
    }

    if (keyRecord.expires_at && new Date(keyRecord.expires_at).getTime() < Date.now()) {
      return jsonResponse({ error: 'CLI API key has expired' }, 401);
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

      if (decodedCursor && orderParam && decodedCursor.o !== orderParam) {
        return jsonResponse(
          { error: 'Order parameter does not match pagination cursor.' },
          400
        );
      }

      const sortOrder: 'asc' | 'desc' =
        decodedCursor?.o ?? (orderParam === 'asc' ? 'asc' : 'desc');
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

      let countQuery = supabaseAdmin
        .from('corpus_uploads')
        .select('id', { count: 'exact', head: true });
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
        .select('*')
        .order('created_at', { ascending })
        .order('id', { ascending });

      if (datasetName) {
        listQuery = listQuery.eq('dataset_name', datasetName);
      }
      if (sinceParam) {
        listQuery = listQuery.gte('created_at', sinceParam);
      }

      if (decodedCursor) {
        const tsQuoted = JSON.stringify(decodedCursor.c);
        const idQuoted = JSON.stringify(decodedCursor.i);
        const op = ascending ? 'gt' : 'lt';
        listQuery = listQuery.or(
          `created_at.${op}.${tsQuoted},and(created_at.eq.${tsQuoted},id.${op}.${idQuoted})`
        );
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
      const nextCursor =
        hasMore && lastRow ? encodeCursor(lastRow.created_at, lastRow.id, sortOrder) : null;

      const rows = pageRows.map((row) => ({
        corpus_seq: typeof row.corpus_seq === 'number' ? row.corpus_seq : null,
        batch_id: row.batch_id,
        original_filename: row.original_filename,
        dataset_name: row.dataset_name,
        model_version: row.model_version,
        file_size_bytes: row.file_size_bytes,
        status: row.status,
        created_at: row.created_at,
      }));

      return jsonResponse({
        count: rows.length,
        total_count: typeof totalCount === 'number' ? totalCount : rows.length,
        limit,
        offset: decodedCursor ? null : parsedOffset,
        order: sortOrder,
        has_more: hasMore,
        next_cursor: nextCursor,
        next_offset: !decodedCursor && hasMore ? parsedOffset + rows.length : null,
        archives: rows,
      });
    }

    let archiveQuery = supabaseAdmin.from('corpus_uploads').select('*');

    if (action === 'download') {
      if (!batchId) {
        return jsonResponse({ error: 'batch_id is required for action=download' }, 400);
      }
      archiveQuery = archiveQuery.eq('batch_id', batchId);
    } else if (action === 'latest') {
      if (datasetName) {
        archiveQuery = archiveQuery.eq('dataset_name', datasetName);
      }
      archiveQuery = archiveQuery.order('created_at', { ascending: false }).limit(1);
    } else {
      return jsonResponse(
        { error: 'Unsupported action. Use latest, list, or download.' },
        400
      );
    }

    const { data: archive, error: archiveError } = await archiveQuery.maybeSingle();
    if (archiveError) {
      return jsonResponse({ error: archiveError.message }, 500);
    }
    if (!archive) {
      return jsonResponse({ error: 'No matching corpus archive found' }, 404);
    }

    let resolvedSeq: number | null =
      typeof archive.corpus_seq === 'number' ? archive.corpus_seq : null;

    if (resolvedSeq === null) {
      const { count } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id', { count: 'exact', head: true })
        .lte('created_at', archive.created_at);
      if (typeof count === 'number' && count >= 1) {
        resolvedSeq = count;
      }
    }

    const { data: signedData, error: signedError } = await supabaseAdmin.storage
      .from('corpus-archives')
      .createSignedUrl(archive.storage_path, expiresIn);

    if (signedError || !signedData?.signedUrl) {
      return jsonResponse(
        { error: signedError?.message || 'Failed to generate signed URL' },
        500
      );
    }

    return jsonResponse({
      corpus_seq: resolvedSeq,
      batch_id: archive.batch_id,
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
    const message = err instanceof Error ? err.message : 'Unexpected server error';
    return jsonResponse({ error: message }, 500);
  }
});
