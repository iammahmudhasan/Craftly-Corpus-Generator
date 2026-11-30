import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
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

function encodeCursor(seq: number): string {
  const payload = JSON.stringify({ s: seq, o: 'asc' });
  const bytes = new TextEncoder().encode(payload);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeCursor(raw: string): number | null {
  if (/^\d+$/.test(raw)) {
    const n = Number(raw);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }
  try {
    const padded = raw.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((raw.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { s?: unknown };
    return typeof parsed.s === 'number' && Number.isSafeInteger(parsed.s) && parsed.s >= 0
      ? parsed.s
      : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  const reqUrl = new URL(req.url);
  const reqSubPath = extractSubPath(reqUrl.pathname);
  const reqAction = reqUrl.searchParams.get('action')?.trim().toLowerCase() || '';
  const isBackfillRoute = reqSubPath === '/backfill' || (!reqSubPath && reqAction === 'backfill');

  if (req.method !== 'GET' && !(req.method === 'POST' && isBackfillRoute)) {
    return jsonResponse({ error: 'Method not allowed. Use GET (or POST for action=backfill).' }, 405);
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

    // Admin Backfill Endpoint: repairs missing/duplicate serials & backfills verified SHA-256 digests in batches
    if (isBackfillRoute) {
      const batchLimit = Math.min(
        Math.max(parseNonNegativeInt(url.searchParams.get('limit'), 50) ?? 50, 1),
        100
      );

      // Load all non-failed rows in publication order to detect NULL/duplicate serials cleanly
      const allRows: {
        id: string;
        batch_id: string;
        corpus_seq: number | null;
        storage_path: string;
        sha256: string | null;
        created_at: string;
      }[] = [];
      let scanFrom = 0;
      while (true) {
        const { data: chunk, error: chunkErr } = await supabaseAdmin
          .from('corpus_uploads')
          .select('id, batch_id, corpus_seq, storage_path, sha256, created_at')
          .neq('status', 'failed')
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(scanFrom, scanFrom + 999);
        if (chunkErr) return jsonResponse({ error: chunkErr.message }, 500);
        const list = (chunk ?? []) as typeof allRows;
        allRows.push(...list);
        if (list.length < 1000) break;
        scanFrom += 1000;
      }

      const seqCounts = new Map<number, number>();
      let hasMissingOrDupSeq = false;
      for (const r of allRows) {
        if (typeof r.corpus_seq !== 'number' || r.corpus_seq < 1) {
          hasMissingOrDupSeq = true;
        } else {
          const next = (seqCounts.get(r.corpus_seq) || 0) + 1;
          seqCounts.set(r.corpus_seq, next);
          if (next > 1) hasMissingOrDupSeq = true;
        }
      }

      let repairedSerials = 0;
      if (hasMissingOrDupSeq) {
        // Assign permanent monotonic 1..N serials if NULLs or duplicates remain (preserves batch_ids)
        for (let idx = 0; idx < allRows.length; idx++) {
          const targetSeq = idx + 1;
          if (allRows[idx].corpus_seq !== targetSeq) {
            const { error: upErr } = await supabaseAdmin
              .from('corpus_uploads')
              .update({ corpus_seq: targetSeq })
              .eq('id', allRows[idx].id);
            if (!upErr) {
              allRows[idx].corpus_seq = targetSeq;
              repairedSerials += 1;
            }
          }
        }
      }

      const missingShaRows = allRows.filter(
        (r) => typeof r.sha256 !== 'string' || r.sha256.length !== 64
      );
      let backfilledSha = 0;
      const shaErrors: { batch_id: string; error: string }[] = [];

      for (const row of missingShaRows.slice(0, batchLimit)) {
        const { data: blob, error: dlErr } = await supabaseAdmin.storage
          .from('corpus-archives')
          .download(row.storage_path);
        if (dlErr || !blob) {
          shaErrors.push({ batch_id: row.batch_id, error: dlErr?.message || 'Download failed' });
          continue;
        }
        const computed = await sha256BytesHex(await blob.arrayBuffer());
        const { error: saveErr } = await supabaseAdmin
          .from('corpus_uploads')
          .update({ sha256: computed })
          .eq('id', row.id);
        if (saveErr) {
          shaErrors.push({ batch_id: row.batch_id, error: saveErr.message });
        } else {
          backfilledSha += 1;
        }
      }

      return jsonResponse({
        ok: true,
        total_published: allRows.length,
        repaired_serials: repairedSerials,
        backfilled_sha256: backfilledSha,
        remaining_sha256: Math.max(0, missingShaRows.length - backfilledSha),
        errors: shaErrors,
      });
    }

    // Aggregate stats
    if (subPath === '/stats' || (!subPath && actionParam === 'stats')) {
      let totalCount = 0;
      let indexedSeqCount = 0;
      let missingSha256Count = 0;
      let highestCorpusSeq: number | null = null;
      let totalSizeBytes = 0;
      const seqSeen = new Map<number, number>();
      const pageSize = 1000;
      let from = 0;

      while (true) {
        let statsQuery = supabaseAdmin
          .from('corpus_uploads')
          .select('corpus_seq, file_size_bytes, sha256')
          .neq('status', 'failed')
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + pageSize - 1);

        if (datasetName) {
          statsQuery = statsQuery.eq('dataset_name', datasetName);
        }

        const { data: batch, error: statsError } = await statsQuery;
        if (statsError) {
          return jsonResponse({ error: statsError.message }, 500);
        }

        const rows = (batch ?? []) as {
          corpus_seq: number | null;
          file_size_bytes: number | null;
          sha256?: string | null;
        }[];
        for (const row of rows) {
          totalCount += 1;
          if (typeof row.file_size_bytes === 'number' && row.file_size_bytes > 0) {
            totalSizeBytes += row.file_size_bytes;
          }
          if (typeof row.corpus_seq === 'number' && row.corpus_seq >= 1) {
            indexedSeqCount += 1;
            seqSeen.set(row.corpus_seq, (seqSeen.get(row.corpus_seq) || 0) + 1);
            if (highestCorpusSeq === null || row.corpus_seq > highestCorpusSeq) {
              highestCorpusSeq = row.corpus_seq;
            }
          }
          if (typeof row.sha256 !== 'string' || row.sha256.length !== 64) {
            missingSha256Count += 1;
          }
        }

        if (rows.length < pageSize) {
          break;
        }
        from += pageSize;
      }

      let duplicateSeqCount = 0;
      for (const count of seqSeen.values()) {
        if (count > 1) duplicateSeqCount += count - 1;
      }

      return jsonResponse({
        total_count: totalCount,
        indexed_seq_count: indexedSeqCount,
        missing_seq_count: totalCount - indexedSeqCount,
        duplicate_seq_count: duplicateSeqCount,
        missing_sha256_count: missingSha256Count,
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

      const cursorParam = url.searchParams.get('cursor')?.trim() || null;
      const cursorSeq = cursorParam ? decodeCursor(cursorParam) : null;
      if (cursorParam && cursorSeq === null) {
        return jsonResponse({ error: 'Invalid cursor parameter.' }, 400);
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
        .order('created_at', { ascending: true })
        .order('id', { ascending: true });

      if (datasetName) {
        countQuery = countQuery.eq('dataset_name', datasetName);
        listQuery = listQuery.eq('dataset_name', datasetName);
      }
      if (afterSeq !== null) {
        countQuery = countQuery.gt('corpus_seq', afterSeq);
        listQuery = listQuery.gt('corpus_seq', afterSeq);
      }
      if (cursorSeq !== null) {
        listQuery = listQuery.gt('corpus_seq', cursorSeq).limit(limit + 1);
      } else {
        listQuery = listQuery.range(offset, offset + limit);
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
      const lastRow = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;
      const endCursor =
        lastRow && typeof lastRow.corpus_seq === 'number' ? encodeCursor(lastRow.corpus_seq) : null;

      return jsonResponse({
        count: pageRows.length,
        total_count: typeof totalCount === 'number' ? totalCount : pageRows.length,
        limit,
        offset: cursorSeq !== null ? null : offset,
        has_more: hasMore,
        next_offset: cursorSeq === null && hasMore ? offset + pageRows.length : null,
        next_cursor: hasMore ? endCursor : null,
        end_cursor: endCursor,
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
