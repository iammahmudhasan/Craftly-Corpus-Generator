import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

async function sha256Hex(raw: string): Promise<string> {
  return sha256BytesHex(new TextEncoder().encode(raw));
}

function formatSerialFilename(seq: number | null | undefined): string | null {
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq <= 0) {
    return null;
  }
  return `corpus_${String(seq).padStart(6, '0')}.zip`;
}

function parseNonNegativeInt(raw: string | null, fallback: number): number | null {
  if (raw === null || raw.trim() === '') return fallback;
  if (!/^\d+$/.test(raw.trim())) return null;
  const num = Number(raw.trim());
  return Number.isSafeInteger(num) && num >= 0 ? num : null;
}

function extractSubPath(pathname: string): string {
  const normalized = pathname.replace(/\/+$/, '');
  const marker = '/corpus-api';
  const idx = normalized.lastIndexOf(marker);
  if (idx === -1) return '';
  return normalized.slice(idx + marker.length);
}

interface CorpusRow {
  id: string;
  batch_id: string;
  corpus_seq: number | null;
  original_filename: string;
  storage_path: string;
  dataset_name: string;
  model_version: string;
  file_size_bytes: number;
  sha256?: string | null;
  status: string;
  created_at: string;
}

function serializeCorpusSummary(row: CorpusRow) {
  const seq = typeof row.corpus_seq === 'number' ? row.corpus_seq : null;
  return {
    id: row.id,
    batch_id: row.batch_id,
    corpus_seq: seq,
    filename: formatSerialFilename(seq),
    original_filename: row.original_filename,
    dataset_name: row.dataset_name,
    model_version: row.model_version,
    file_size_bytes: row.file_size_bytes,
    sha256: typeof row.sha256 === 'string' ? row.sha256 : null,
    status: row.status,
    created_at: row.created_at,
  };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  if (req.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed. Use GET.' }, 405);
  }

  try {
    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!token || !token.startsWith('cfk_')) {
      return jsonResponse(
        { error: 'Invalid or missing CLI API key. Expected Authorization: Bearer cfk_...' },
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

    // 1. Validate hashed CLI key against public.cli_api_keys
    const keyHash = await sha256Hex(token);
    const { data: keyRecord, error: keyError } = await supabaseAdmin
      .from('cli_api_keys')
      .select('id, name, created_by, is_active, expires_at')
      .eq('key_hash', keyHash)
      .maybeSingle();

    if (keyError) {
      return jsonResponse({ error: keyError.message }, 500);
    }

    if (!keyRecord || !keyRecord.is_active) {
      return jsonResponse({ error: 'Unauthorized or revoked CLI API key' }, 401);
    }

    if (keyRecord.expires_at && new Date(keyRecord.expires_at).getTime() < Date.now()) {
      return jsonResponse({ error: 'CLI API key has expired' }, 401);
    }

    // 2. Enforce that the key creator still holds Admin role in public.profiles
    const { data: ownerProfile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id, role')
      .eq('id', keyRecord.created_by)
      .maybeSingle();

    if (profileError) {
      return jsonResponse({ error: profileError.message }, 500);
    }

    const ownerRole = String(ownerProfile?.role || '').trim().toLowerCase();
    if (ownerRole !== 'admin') {
      return jsonResponse(
        { error: 'Forbidden: CLI key creator must hold admin role.' },
        403
      );
    }

    // Update last_used_at after auth & admin verification succeed
    await supabaseAdmin
      .from('cli_api_keys')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', keyRecord.id);

    // 3. Route request cleanly via REST subpath or ?action= fallback
    const url = new URL(req.url);
    const subPath = extractSubPath(url.pathname);
    const actionParam = url.searchParams.get('action')?.trim().toLowerCase() || '';
    const datasetName = url.searchParams.get('dataset')?.trim() || '';
    const expiresIn = Math.min(
      Math.max(Number(url.searchParams.get('ttl') || '120') || 120, 30),
      900
    );

    // Health check
    if (subPath === '/health' || (!subPath && actionParam === 'health')) {
      return jsonResponse({
        ok: true,
        service: 'craftly-corpus-api',
      });
    }

    // Aggregate stats
    if (subPath === '/stats' || (!subPath && actionParam === 'stats')) {
      let totalCount = 0;
      let highestCorpusSeq: number | null = null;
      let totalSizeBytes = 0;
      const pageSize = 1000;
      let from = 0;

      while (true) {
        let statsQuery = supabaseAdmin
          .from('corpus_uploads')
          .select('corpus_seq, file_size_bytes')
          .neq('status', 'failed')
          .order('corpus_seq', { ascending: true })
          .range(from, from + pageSize - 1);

        if (datasetName) {
          statsQuery = statsQuery.eq('dataset_name', datasetName);
        }

        const { data: batch, error: statsError } = await statsQuery;
        if (statsError) {
          return jsonResponse({ error: statsError.message }, 500);
        }

        const rows = (batch ?? []) as { corpus_seq: number | null; file_size_bytes: number | null }[];
        for (const row of rows) {
          totalCount += 1;
          if (typeof row.file_size_bytes === 'number' && row.file_size_bytes > 0) {
            totalSizeBytes += row.file_size_bytes;
          }
          if (
            typeof row.corpus_seq === 'number' &&
            (highestCorpusSeq === null || row.corpus_seq > highestCorpusSeq)
          ) {
            highestCorpusSeq = row.corpus_seq;
          }
        }

        if (rows.length < pageSize) {
          break;
        }
        from += pageSize;
      }

      return jsonResponse({
        total_count: totalCount,
        highest_corpus_seq: highestCorpusSeq,
        total_size_bytes: totalSizeBytes,
        total_size_kb: Number((totalSizeBytes / 1024).toFixed(2)),
      });
    }

    // List corpora
    if (subPath === '/corpora' || (!subPath && actionParam === 'list')) {
      const limitRaw = parseNonNegativeInt(url.searchParams.get('limit'), 50);
      if (limitRaw === null || limitRaw < 1) {
        return jsonResponse({ error: 'Invalid limit parameter. Must be a positive integer.' }, 400);
      }
      const limit = Math.min(limitRaw, 500);

      const offset = parseNonNegativeInt(url.searchParams.get('offset'), 0);
      if (offset === null) {
        return jsonResponse({ error: 'Invalid offset parameter. Must be a non-negative integer.' }, 400);
      }

      const afterSeqParam = url.searchParams.get('after_seq');
      const afterSeq =
        afterSeqParam !== null && afterSeqParam.trim() !== ''
          ? parseNonNegativeInt(afterSeqParam, -1)
          : null;
      if (afterSeqParam !== null && afterSeqParam.trim() !== '' && afterSeq === null) {
        return jsonResponse(
          { error: 'Invalid after_seq parameter. Must be a non-negative integer.' },
          400
        );
      }

      let countQuery = supabaseAdmin
        .from('corpus_uploads')
        .select('id', { count: 'exact', head: true })
        .neq('status', 'failed')
        .not('corpus_seq', 'is', null);

      let listQuery = supabaseAdmin
        .from('corpus_uploads')
        .select('*')
        .neq('status', 'failed')
        .not('corpus_seq', 'is', null)
        .order('corpus_seq', { ascending: true })
        .range(offset, offset + limit);

      if (datasetName) {
        countQuery = countQuery.eq('dataset_name', datasetName);
        listQuery = listQuery.eq('dataset_name', datasetName);
      }
      if (afterSeq !== null) {
        countQuery = countQuery.gt('corpus_seq', afterSeq);
        listQuery = listQuery.gt('corpus_seq', afterSeq);
      }

      const [{ count: totalCount, error: countError }, { data: listRows, error: listError }] =
        await Promise.all([countQuery, listQuery]);

      if (countError) {
        return jsonResponse({ error: countError.message }, 500);
      }
      if (listError) {
        return jsonResponse({ error: listError.message }, 500);
      }

      const fetched = (listRows ?? []) as CorpusRow[];
      const hasMore = fetched.length > limit;
      const pageRows = hasMore ? fetched.slice(0, limit) : fetched;

      return jsonResponse({
        count: pageRows.length,
        total_count: typeof totalCount === 'number' ? totalCount : pageRows.length,
        limit,
        offset,
        has_more: hasMore,
        corpora: pageRows.map(serializeCorpusSummary),
      });
    }

    // Resolve single corpus archive (latest or by :seq_or_id / ?seq= / ?batch_id=)
    let targetQuery = supabaseAdmin
      .from('corpus_uploads')
      .select('*')
      .neq('status', 'failed')
      .not('corpus_seq', 'is', null);

    if (subPath === '/corpora/latest' || (!subPath && actionParam === 'latest')) {
      if (datasetName) {
        targetQuery = targetQuery.eq('dataset_name', datasetName);
      }
      targetQuery = targetQuery.order('corpus_seq', { ascending: false }).limit(1);
    } else if (
      subPath.startsWith('/corpora/') ||
      (!subPath &&
        (actionParam === 'get' ||
          actionParam === 'download' ||
          (!actionParam && (url.searchParams.has('seq') || url.searchParams.has('batch_id')))))
    ) {
      const pathTarget = subPath.startsWith('/corpora/')
        ? decodeURIComponent(subPath.slice('/corpora/'.length)).trim()
        : '';
      const seqParam = url.searchParams.get('seq')?.trim() || '';
      const batchIdParam = url.searchParams.get('batch_id')?.trim() || '';
      const identifier = pathTarget || seqParam || batchIdParam;

      if (!identifier) {
        return jsonResponse(
          { error: 'Missing corpus identifier. Provide :seq_or_id, seq, or batch_id.' },
          400
        );
      }

      if (/^\d+$/.test(identifier)) {
        const seqNum = Number(identifier);
        if (!Number.isSafeInteger(seqNum) || seqNum < 1) {
          return jsonResponse({ error: 'corpus_seq must be a positive integer.' }, 400);
        }
        targetQuery = targetQuery.eq('corpus_seq', seqNum);
      } else if (UUID_REGEX.test(identifier)) {
        targetQuery = targetQuery.eq('batch_id', identifier);
      } else {
        return jsonResponse(
          { error: 'Invalid corpus identifier. Expected a numeric corpus_seq or UUID batch_id.' },
          400
        );
      }
    } else {
      return jsonResponse(
        {
          error:
            'Route not found. Supported endpoints: /health, /stats, /corpora, /corpora/latest, /corpora/:seq_or_id (or ?action=health|stats|list|latest|get).',
        },
        404
      );
    }

    const { data: archiveData, error: archiveError } = await targetQuery.maybeSingle();
    if (archiveError) {
      return jsonResponse({ error: archiveError.message }, 500);
    }
    if (!archiveData) {
      return jsonResponse({ error: 'Corpus archive not found' }, 404);
    }

    const archive = archiveData as CorpusRow;
    let resolvedSha256 =
      typeof archive.sha256 === 'string' && archive.sha256.length === 64
        ? archive.sha256
        : null;

    if (!resolvedSha256) {
      const { data: blobData, error: blobError } = await supabaseAdmin.storage
        .from('corpus-archives')
        .download(archive.storage_path);
      if (!blobError && blobData) {
        resolvedSha256 = await sha256BytesHex(await blobData.arrayBuffer());
        await supabaseAdmin
          .from('corpus_uploads')
          .update({ sha256: resolvedSha256 })
          .eq('id', archive.id);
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
      ...serializeCorpusSummary({ ...archive, sha256: resolvedSha256 }),
      expires_in_seconds: expiresIn,
      download_url: signedData.signedUrl,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected server error';
    return jsonResponse({ error: message }, 500);
  }
});
