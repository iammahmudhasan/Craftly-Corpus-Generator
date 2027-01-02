import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  compareArchiveGroups,
  inspectArchiveBytes,
  parseZipMembers,
} from './audit_metrics.mjs';
import { archiveStorage } from '../_shared/archive_storage.ts';
import { withEdgeErrorLog } from '../_shared/edge_errors.ts';
import { touchKeyUsage } from '../_shared/key_usage.ts';
import { retryDbRead } from '../_shared/db_retry.ts';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-quality-status, x-quality-notes, x-move-to-active',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, OPTIONS',
};

const VALID_UPLOAD_STATUSES = new Set(['queued', 'processing', 'completed', 'failed']);
const VALID_QUALITY_STATUSES = new Set([
  'unchecked',
  'in_quality_check',
  'needs_fix',
  'quality_passed',
]);
const MAX_ARCHIVE_BYTES = 5242880;
const AUDIT_REF_BUCKET = 'corpus-audit-references';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CORPUS_UPLOAD_SELECT_FIELDS =
  'id, batch_id, uploaded_by, corpus_seq, original_filename, storage_path, dataset_name, model_version, file_size_bytes, sha256, status, training_status, training_queued_at, in_quality_queue, quality_status, quality_notes, quality_queued_at, quality_checked_at, is_trashed, trashed_at, created_at';

function isSafeStoragePath(storagePath: unknown): storagePath is string {
  if (typeof storagePath !== 'string') return false;
  const trimmed = storagePath.trim();
  if (!trimmed || trimmed.startsWith('/') || /(^|\/)\.\.(\/|$)/.test(trimmed)) {
    return false;
  }
  return trimmed.includes('/') && trimmed.toLowerCase().endsWith('.zip');
}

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

async function computeCanonicalZipContentSha256(raw: Uint8Array): Promise<string | null> {
  try {
    const members = await parseZipMembers(raw);
    if (!members || members.size === 0) return null;
    const encoder = new TextEncoder();
    const sortedPaths = Array.from(members.keys()).sort();
    const chunks: Uint8Array[] = [];
    let totalLen = 0;
    for (const entryPath of sortedPaths) {
      const data = members.get(entryPath)!;
      const header = encoder.encode(`${entryPath}\0${data.byteLength}\0`);
      chunks.push(header, data);
      totalLen += header.byteLength + data.byteLength;
    }
    const combined = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return await sha256BytesHex(combined);
  } catch {
    return null;
  }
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

/** An address with a broken percent sign names no corpus; it is not a fault of the server. */
function decodePathPart(part: string): string {
  try {
    return decodeURIComponent(part).trim();
  } catch {
    return '';
  }
}

interface CorpusRow {
  id: string;
  batch_id: string;
  uploaded_by?: string;
  corpus_seq: number | null;
  original_filename: string;
  storage_path: string;
  dataset_name: string;
  model_version: string;
  file_size_bytes: number;
  sha256?: string | null;
  status: string;
  training_status?: string;
  training_queued_at?: string | null;
  in_quality_queue?: boolean;
  quality_status?: string;
  quality_notes?: string | null;
  quality_queued_at?: string | null;
  quality_checked_at?: string | null;
  is_trashed?: boolean;
  trashed_at?: string | null;
  created_at: string;
}

interface ContributorInfo {
  full_name: string | null;
  email: string | null;
}

function serializeCorpusSummary(
  row: CorpusRow,
  contributorLookup?: Map<string, ContributorInfo>,
  signedUrl?: { downloadUrl: string; expiresInSeconds: number } | null,
  includeStoragePath = false
) {
  const seq = typeof row.corpus_seq === 'number' ? row.corpus_seq : null;
  const contributor = row.uploaded_by ? contributorLookup?.get(row.uploaded_by) : undefined;
  return {
    id: row.id,
    batch_id: row.batch_id,
    uploaded_by: row.uploaded_by ?? null,
    contributor_name: contributor?.full_name ?? null,
    contributor_email: contributor?.email ?? null,
    corpus_seq: seq,
    filename: formatSerialFilename(seq),
    original_filename: row.original_filename,
    ...(includeStoragePath ? { storage_path: row.storage_path } : {}),
    dataset_name: row.dataset_name,
    model_version: row.model_version,
    file_size_bytes: row.file_size_bytes,
    sha256: typeof row.sha256 === 'string' ? row.sha256 : null,
    status: row.status,
    training_status: row.training_status ?? 'none',
    training_queued_at: row.training_queued_at ?? null,
    in_quality_queue: Boolean(row.in_quality_queue),
    quality_status: row.quality_status ?? 'unchecked',
    quality_notes: row.quality_notes ?? null,
    quality_queued_at: row.quality_queued_at ?? null,
    quality_checked_at: row.quality_checked_at ?? null,
    is_trashed: Boolean(row.is_trashed),
    trashed_at: row.trashed_at ?? null,
    created_at: row.created_at,
    ...(signedUrl
      ? {
          download_url: signedUrl.downloadUrl,
          expires_in_seconds: signedUrl.expiresInSeconds,
        }
      : {}),
  };
}

async function loadContributorDirectory(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): Promise<Map<string, ContributorInfo>> {
  const lookup = new Map<string, ContributorInfo>();
  const { data: profilesData } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name');

  for (const p of (profilesData ?? []) as { id: string; full_name: string | null }[]) {
    lookup.set(p.id, { full_name: p.full_name ?? null, email: null });
  }

  let page = 1;
  while (true) {
    const { data: usersPage, error: usersErr } = await supabaseAdmin.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (usersErr) break;
    const users = usersPage?.users ?? [];
    for (const u of users) {
      const existing = lookup.get(u.id);
      const metaName =
        typeof u.user_metadata?.full_name === 'string' && u.user_metadata.full_name.trim()
          ? u.user_metadata.full_name.trim()
          : null;
      lookup.set(u.id, {
        full_name: existing?.full_name || metaName || null,
        email: u.email ?? null,
      });
    }
    if (users.length < 1000) break;
    page += 1;
  }

  return lookup;
}

function matchContributorIds(
  lookup: Map<string, ContributorInfo>,
  rawFilter: string
): string[] {
  const q = rawFilter.trim().toLowerCase();
  if (!q) return [];
  if (UUID_REGEX.test(q)) {
    return [q];
  }
  const matched: string[] = [];
  for (const [id, info] of lookup.entries()) {
    if (
      id.toLowerCase() === q ||
      (info.full_name && info.full_name.toLowerCase().includes(q)) ||
      (info.email && info.email.toLowerCase().includes(q))
    ) {
      matched.push(id);
    }
  }
  return matched;
}

async function fetchActiveAuditReference(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  expiresIn: number
) {
  const { data: refRow, error: refErr } = await supabaseAdmin
    .from('audit_reference_archives')
    .select(
      'id, uploaded_by, original_filename, storage_path, file_size_bytes, sha256, mime_type, notes, is_active, created_at, updated_at'
    )
    .eq('is_active', true)
    .maybeSingle();

  if (refErr) {
    throw new Error(refErr.message || 'Failed to read audit reference archive');
  }
  if (!refRow) {
    return null;
  }

  const { data: signedData } = await supabaseAdmin.storage
    .from(AUDIT_REF_BUCKET)
    .createSignedUrl(refRow.storage_path, expiresIn);

  return {
    id: refRow.id,
    original_filename: refRow.original_filename,
    storage_path: refRow.storage_path,
    bucket: AUDIT_REF_BUCKET,
    file_size_bytes: refRow.file_size_bytes,
    sha256: refRow.sha256,
    mime_type: refRow.mime_type,
    notes: refRow.notes ?? null,
    created_at: refRow.created_at,
    updated_at: refRow.updated_at,
    download_url: signedData?.signedUrl ?? null,
    expires_in_seconds: signedData?.signedUrl ? expiresIn : null,
  };
}

interface DecodedCursor {
  s: number;
  o?: 'asc' | 'desc';
  t?: string;
  i?: string;
}

function encodeCursor(seq: number, createdAt?: string, id?: string, order: 'asc' | 'desc' = 'asc'): string {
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

function decodeCursor(raw: string): DecodedCursor | null {
  if (/^\d+$/.test(raw)) {
    const n = Number(raw);
    return Number.isSafeInteger(n) && n >= 0 ? { s: numOrZero(n) } : null;
  }
  try {
    const padded = raw.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((raw.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      s?: unknown;
      o?: unknown;
      t?: unknown;
      i?: unknown;
    };
    if (typeof parsed.s !== 'number' || !Number.isSafeInteger(parsed.s) || parsed.s < 0) {
      return null;
    }
    if (parsed.o !== undefined && parsed.o !== 'asc' && parsed.o !== 'desc') {
      return null;
    }
    const order = parsed.o as 'asc' | 'desc' | undefined;
    if (parsed.t !== undefined || parsed.i !== undefined) {
      if (
        typeof parsed.t !== 'string' ||
        Number.isNaN(Date.parse(parsed.t)) ||
        typeof parsed.i !== 'string' ||
        !UUID_REGEX.test(parsed.i)
      ) {
        return null;
      }
      return { s: parsed.s, ...(order ? { o: order } : {}), t: parsed.t, i: parsed.i };
    }
    return { s: parsed.s, ...(order ? { o: order } : {}) };
  } catch {
    return null;
  }
}

function numOrZero(n: number): number {
  return Number.isSafeInteger(n) && n >= 0 ? n : 0;
}

// deno-lint-ignore no-explicit-any
function applyKeysetCursorFilter(query: any, cursor: DecodedCursor, ascending = true): any {
  // Descending pages must continue below the cursor, not above it.
  const op = ascending ? 'gt' : 'lt';
  if (cursor.t && cursor.i) {
    const tQuoted = JSON.stringify(cursor.t);
    const iQuoted = JSON.stringify(cursor.i);
    return query.or(
      `corpus_seq.${op}.${cursor.s},and(corpus_seq.eq.${cursor.s},created_at.${op}.${tQuoted}),and(corpus_seq.eq.${cursor.s},created_at.eq.${tQuoted},id.${op}.${iQuoted})`
    );
  }
  return ascending ? query.gt('corpus_seq', cursor.s) : query.lt('corpus_seq', cursor.s);
}

async function repairMissingAndDuplicateSerials(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): Promise<{
  repairedSerials: number;
  rows: {
    id: string;
    batch_id: string;
    uploaded_by?: string | null;
    corpus_seq: number | null;
    storage_path: string;
    sha256: string | null;
    content_sha256?: string | null;
    created_at: string;
  }[];
}> {
  // Prefer atomic DB RPC when schema.sql has been applied
  let rpcRepaired = 0;
  let rpcSucceeded = false;
  try {
    const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc('repair_corpus_upload_sequences');
    if (!rpcErr && rpcData && typeof rpcData.repaired_serials === 'number') {
      rpcRepaired = rpcData.repaired_serials;
      rpcSucceeded = true;
    }
  } catch {
    // Fallback to client-side repair below when RPC is not yet installed
  }

  const allRows: {
    id: string;
    batch_id: string;
    uploaded_by?: string | null;
    corpus_seq: number | null;
    storage_path: string;
    sha256: string | null;
    content_sha256?: string | null;
    created_at: string;
  }[] = [];
  let scanFrom = 0;
  while (true) {
    const { data: chunk, error: chunkErr } = await supabaseAdmin
      .from('corpus_uploads')
      .select('id, batch_id, uploaded_by, corpus_seq, storage_path, sha256, content_sha256, created_at')
      .neq('status', 'failed')
      // Trashed rows never hold a serial (the DB trigger forces NULL), so never try to number them.
      .eq('is_trashed', false)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(scanFrom, scanFrom + 999);
    if (chunkErr) throw new Error(chunkErr.message);
    const list = (chunk ?? []) as typeof allRows;
    allRows.push(...list);
    if (list.length < 1000) break;
    scanFrom += 1000;
  }

  // Fallback repair in JS preserving valid unique serials (never collides with existing unique serials)
  const seenSeq = new Set<number>();
  let maxSeq = 0;
  const rowsToAssign: typeof allRows = [];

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

  let repairedSerials = 0;
  // The atomic RPC already repaired numbering under a lock; the JS fallback is only for
  // databases where that RPC is not installed.
  if (rpcSucceeded) {
    return { repairedSerials: rpcRepaired, rows: allRows };
  }
  for (const r of rowsToAssign) {
    maxSeq += 1;
    const { data: updated, error: upErr } = await supabaseAdmin
      .from('corpus_uploads')
      .update({ corpus_seq: maxSeq })
      .eq('id', r.id)
      .select('corpus_seq')
      .maybeSingle();
    // The serial trigger decides the final value (it may keep or clear it), so trust only
    // what the database returns.
    if (!upErr && typeof updated?.corpus_seq === 'number') {
      r.corpus_seq = updated.corpus_seq;
      if (updated.corpus_seq > maxSeq) maxSeq = updated.corpus_seq;
      repairedSerials += 1;
    }
  }

  return { repairedSerials: rpcRepaired + repairedSerials, rows: allRows };
}

Deno.serve(withEdgeErrorLog('corpus-api', async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  const reqUrl = new URL(req.url);
  const reqSubPath = extractSubPath(reqUrl.pathname);
  const reqAction = reqUrl.searchParams.get('action')?.trim().toLowerCase() || '';
  const isBackfillRoute = reqSubPath === '/backfill' || (!reqSubPath && reqAction === 'backfill');
  const isCompleteRoute =
    reqSubPath === '/training-queue/complete' ||
    reqSubPath === '/batches/complete' ||
    (!reqSubPath && reqAction === 'complete');
  const isMarkStatusRoute =
    reqSubPath === '/batches/status' ||
    (!reqSubPath && (reqAction === 'mark_status' || reqAction === 'set_status'));
  const isQualityEnqueueRoute =
    reqSubPath === '/quality-queue/enqueue' ||
    (!reqSubPath && (reqAction === 'send_to_quality_check' || reqAction === 'quality_enqueue'));
  const isQualityStatusRoute =
    reqSubPath === '/quality-queue/status' ||
    (!reqSubPath && (reqAction === 'quality_status' || reqAction === 'quality_update'));
  const isQualityPromoteRoute =
    reqSubPath === '/quality-queue/promote' ||
    reqSubPath === '/quality-queue/active' ||
    (!reqSubPath && (reqAction === 'move_to_active' || reqAction === 'promote_to_active'));
  const isQualityReplaceRoute =
    reqSubPath === '/quality-queue/replace' ||
    (!reqSubPath && (reqAction === 'quality_replace' || reqAction === 'replace_archive'));

  const isBatchMutationRoute = isCompleteRoute || isMarkStatusRoute;
  const isQualityMutationRoute =
    isQualityEnqueueRoute || isQualityStatusRoute || isQualityPromoteRoute;

  const isAllowedMutation =
    (req.method === 'POST' && isBackfillRoute) ||
    ((req.method === 'POST' || req.method === 'PATCH') &&
      (isBatchMutationRoute || isQualityMutationRoute)) ||
    ((req.method === 'POST' || req.method === 'PATCH' || req.method === 'PUT') &&
      isQualityReplaceRoute);

  if (req.method !== 'GET' && !isAllowedMutation) {
    return jsonResponse(
      {
        error:
          'Method not allowed. Use GET (or POST/PATCH/PUT for mutation actions).',
      },
      405
    );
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
      .select('id, name, created_by, is_active, expires_at, scope, last_used_at')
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

    // Upload-only contributor keys may only upload through corpus-upload.
    if ((keyRecord.scope ?? 'admin') !== 'admin') {
      return jsonResponse({ code: 'upload_only_key', error: 'This CLI key can only upload. Reading the corpus needs an admin key.' }, 403);
    }
    const archiveAudit = { actor: keyRecord.created_by as string, source: 'corpus-api' };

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

    // Refresh last_used_at (at most every 10 minutes) after auth & admin verification succeed
    await touchKeyUsage(supabaseAdmin, keyRecord);

    // 3. Route request cleanly via REST subpath or ?action= fallback
    const url = new URL(req.url);
    const subPath = extractSubPath(url.pathname);
    const actionParam = url.searchParams.get('action')?.trim().toLowerCase() || '';
    const datasetName = url.searchParams.get('dataset')?.trim() || '';
    const expiresIn = Math.min(
      Math.max(Number(url.searchParams.get('ttl') || '120') || 120, 30),
      900
    );

    // Batch Completion / Status Update Endpoint (POST|PATCH /training-queue/complete | /batches/status | ?action=complete|mark_status)
    if (isBatchMutationRoute) {
      let bodyParams: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            bodyParams = parsed as Record<string, unknown>;
          } else {
            return jsonResponse({ error: 'JSON body must be an object.' }, 400);
          }
        }
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }

      const rawStatus =
        typeof bodyParams.status === 'string'
          ? bodyParams.status.trim().toLowerCase()
          : url.searchParams.get('status')?.trim().toLowerCase() ||
            (isCompleteRoute ? 'completed' : '');

      if (!rawStatus || !VALID_UPLOAD_STATUSES.has(rawStatus)) {
        return jsonResponse(
          { error: 'Valid status is required: queued, processing, completed, or failed.' },
          400
        );
      }

      const parseStringArrayOrCsv = (val: unknown): string[] => {
        if (Array.isArray(val)) {
          return val.map((v) => String(v ?? '').trim()).filter(Boolean);
        }
        if (typeof val === 'string') {
          return val
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
        }
        return [];
      };

      const rawBatchIds = parseStringArrayOrCsv(
        bodyParams.batch_ids ??
          bodyParams.batchIds ??
          bodyParams.batch_id ??
          url.searchParams.get('batch_ids') ??
          url.searchParams.get('batch_id')
      );
      const rawUploadIds = parseStringArrayOrCsv(
        bodyParams.upload_ids ?? bodyParams.uploadIds ?? url.searchParams.get('upload_ids')
      );
      const rawSeqs = Array.isArray(bodyParams.seqs)
        ? bodyParams.seqs
        : parseStringArrayOrCsv(url.searchParams.get('seqs'));

      const batchIds = Array.from(new Set(rawBatchIds.map((id) => id.toLowerCase())));
      const uploadIds = Array.from(new Set(rawUploadIds.map((id) => id.toLowerCase())));
      const seqs = Array.from(
        new Set(
          rawSeqs
            .map((s) => Number(s))
            .filter((n) => Number.isInteger(n) && n >= 1)
        )
      );

      for (const id of batchIds) {
        if (!UUID_REGEX.test(id)) {
          return jsonResponse({ error: `Invalid batch_id UUID: ${id}` }, 400);
        }
      }
      for (const id of uploadIds) {
        if (!UUID_REGEX.test(id)) {
          return jsonResponse({ error: `Invalid upload_id UUID: ${id}` }, 400);
        }
      }

      const totalSelectors = batchIds.length + uploadIds.length + seqs.length;
      if (totalSelectors === 0) {
        return jsonResponse(
          { error: 'Provide batch_ids, upload_ids, or seqs to update status.' },
          400
        );
      }
      if (totalSelectors > 500) {
        return jsonResponse(
          { error: 'Too many targets in one request (max 500 per call).' },
          400
        );
      }

      const nowIso = new Date().toISOString();
      const updatePatch: Record<string, unknown> = {
        status: rawStatus,
        updated_at: nowIso,
      };
      if (rawStatus === 'completed') {
        updatePatch.training_status = 'completed';
        updatePatch.in_quality_queue = false;
        updatePatch.completed_at = nowIso;
      } else if (rawStatus === 'processing') {
        updatePatch.training_status = 'in_training';
        updatePatch.in_quality_queue = false;
        updatePatch.training_queued_at = nowIso;
      } else if (rawStatus === 'queued') {
        updatePatch.training_status = 'none';
        updatePatch.in_quality_queue = false;
        updatePatch.training_queued_at = null;
        updatePatch.training_queued_by = null;
        updatePatch.completed_at = null;
      } else if (rawStatus === 'failed') {
        updatePatch.training_status = 'none';
        updatePatch.in_quality_queue = false;
      }

      const targetDatasetFilter =
        typeof bodyParams.dataset === 'string' && bodyParams.dataset.trim()
          ? bodyParams.dataset.trim()
          : datasetName;

      const updatedRowsMap = new Map<
        string,
        { id: string; batch_id: string; corpus_seq: number | null; status: string }
      >();

      const runSelectorUpdate = async (column: 'batch_id' | 'id' | 'corpus_seq', values: (string | number)[]) => {
        for (let i = 0; i < values.length; i += 100) {
          const chunk = values.slice(i, i + 100);
          let q = supabaseAdmin
            .from('corpus_uploads')
            .update(updatePatch)
            .eq('is_trashed', false)
            .in(column, chunk);
          if (targetDatasetFilter) {
            q = q.eq('dataset_name', targetDatasetFilter);
          }
          const { data: updatedChunk, error: updErr } = await q.select(
            'id, batch_id, corpus_seq, status'
          );
          if (updErr) {
            throw new Error(updErr.message);
          }
          for (const row of (updatedChunk ?? []) as {
            id: string;
            batch_id: string;
            corpus_seq: number | null;
            status: string;
          }[]) {
            updatedRowsMap.set(row.id, row);
          }
        }
      };

      try {
        if (batchIds.length > 0) await runSelectorUpdate('batch_id', batchIds);
        if (uploadIds.length > 0) await runSelectorUpdate('id', uploadIds);
        if (seqs.length > 0) await runSelectorUpdate('corpus_seq', seqs);
      } catch (updErr) {
        console.error('[corpus-api] Batch status update failed:', updErr);
        return jsonResponse({ error: 'Failed to update corpus batch status.' }, 500);
      }

      const updatedRows = Array.from(updatedRowsMap.values());
      if (updatedRows.length > 0) {
        await supabaseAdmin.from('corpus_intake_events').insert({
          batch_id: null,
          event_type: 'cli_batch_status_updated',
          actor_id: keyRecord.created_by,
          payload: {
            status: rawStatus,
            updated_count: updatedRows.length,
            batch_ids: updatedRows.map((r) => r.batch_id).slice(0, 100),
          },
        });
      }

      return jsonResponse({
        ok: true,
        action: isCompleteRoute ? 'complete' : 'mark_status',
        status: rawStatus,
        updated_count: updatedRows.length,
        updated_batches: updatedRows,
      });
    }

    // Quality Check Queue Mutations (POST|PATCH /quality-queue/enqueue|status|promote or ?action=send_to_quality_check|quality_status|move_to_active)
    if (isQualityMutationRoute) {
      let bodyParams: Record<string, unknown> = {};
      try {
        const text = (await req.text()).trim();
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            bodyParams = parsed as Record<string, unknown>;
          } else {
            return jsonResponse({ error: 'JSON body must be an object.' }, 400);
          }
        }
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }

      const parseStringArrayOrCsv = (val: unknown): string[] => {
        if (Array.isArray(val)) {
          return val.map((v) => String(v ?? '').trim()).filter(Boolean);
        }
        if (typeof val === 'string') {
          return val
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
        }
        return [];
      };

      const rawBatchIds = parseStringArrayOrCsv(
        bodyParams.batch_ids ??
          bodyParams.batchIds ??
          bodyParams.batch_id ??
          url.searchParams.get('batch_ids') ??
          url.searchParams.get('batch_id')
      );
      const rawUploadIds = parseStringArrayOrCsv(
        bodyParams.upload_ids ??
          bodyParams.uploadIds ??
          bodyParams.upload_id ??
          url.searchParams.get('upload_ids') ??
          url.searchParams.get('upload_id')
      );
      const rawSeqs = Array.isArray(bodyParams.seqs)
        ? bodyParams.seqs
        : parseStringArrayOrCsv(url.searchParams.get('seqs') ?? url.searchParams.get('seq'));

      const batchIds = Array.from(new Set(rawBatchIds.map((id) => id.toLowerCase())));
      const uploadIds = Array.from(new Set(rawUploadIds.map((id) => id.toLowerCase())));
      const seqs = Array.from(
        new Set(
          rawSeqs
            .map((s) => Number(s))
            .filter((n) => Number.isInteger(n) && n >= 1)
        )
      );

      for (const id of batchIds) {
        if (!UUID_REGEX.test(id)) {
          return jsonResponse({ error: `Invalid batch_id UUID: ${id}` }, 400);
        }
      }
      for (const id of uploadIds) {
        if (!UUID_REGEX.test(id)) {
          return jsonResponse({ error: `Invalid upload_id UUID: ${id}` }, 400);
        }
      }

      if (batchIds.length + uploadIds.length + seqs.length === 0) {
        return jsonResponse(
          { error: 'Provide batch_ids, upload_ids, or seqs to update Quality Check.' },
          400
        );
      }
      if (batchIds.length + uploadIds.length + seqs.length > 500) {
        return jsonResponse(
          { error: 'Too many targets in one request (max 500 per call).' },
          400
        );
      }

      const rawQualityStatus =
        bodyParams.quality_status ??
        bodyParams.qualityStatus ??
        url.searchParams.get('quality_status') ??
        (isQualityEnqueueRoute ? 'in_quality_check' : null);

      let qualityStatus: string | null = null;
      if (rawQualityStatus !== null && rawQualityStatus !== undefined && String(rawQualityStatus).trim() !== '') {
        qualityStatus = String(rawQualityStatus).trim().toLowerCase();
        if (!VALID_QUALITY_STATUSES.has(qualityStatus)) {
          return jsonResponse(
            {
              error:
                'Invalid quality_status. Allowed: unchecked, in_quality_check, needs_fix, quality_passed.',
            },
            400
          );
        }
      }

      const moveToActive =
        typeof bodyParams.move_to_active === 'boolean'
          ? bodyParams.move_to_active
          : typeof bodyParams.moveToActive === 'boolean'
            ? bodyParams.moveToActive
            : url.searchParams.get('move_to_active') === '1'
              ? true
              : isQualityPromoteRoute
                ? true
                : undefined;

      const explicitInQualityQueue =
        typeof bodyParams.in_quality_queue === 'boolean'
          ? bodyParams.in_quality_queue
          : typeof bodyParams.inQualityQueue === 'boolean'
            ? bodyParams.inQualityQueue
            : isQualityEnqueueRoute
              ? true
              : moveToActive !== undefined
                ? !moveToActive
                : null;

      if (
        explicitInQualityQueue === null &&
        qualityStatus === null &&
        bodyParams.quality_notes === undefined &&
        bodyParams.notes === undefined
      ) {
        return jsonResponse(
          { error: 'Provide quality_status, in_quality_queue / move_to_active, or quality_notes.' },
          400
        );
      }

      const targetDatasetFilter =
        typeof bodyParams.dataset === 'string' && bodyParams.dataset.trim()
          ? bodyParams.dataset.trim()
          : datasetName;

      const matchedUploadIds = new Set<string>();
      const resolveSelectorIds = async (
        column: 'batch_id' | 'id' | 'corpus_seq',
        values: (string | number)[]
      ) => {
        for (let i = 0; i < values.length; i += 100) {
          const chunk = values.slice(i, i + 100);
          let q = supabaseAdmin
            .from('corpus_uploads')
            .select('id')
            .eq('is_trashed', false)
            .neq('status', 'failed')
            .in(column, chunk);
          if (targetDatasetFilter) {
            q = q.eq('dataset_name', targetDatasetFilter);
          }
          const { data: rows, error: selErr } = await q;
          if (selErr) throw new Error(selErr.message);
          for (const row of (rows ?? []) as { id: string }[]) {
            matchedUploadIds.add(row.id);
          }
        }
      };

      try {
        if (batchIds.length > 0) await resolveSelectorIds('batch_id', batchIds);
        if (uploadIds.length > 0) await resolveSelectorIds('id', uploadIds);
        if (seqs.length > 0) await resolveSelectorIds('corpus_seq', seqs);
      } catch (err) {
        console.error('[corpus-api] Quality Check selector query failed:', err);
        return jsonResponse({ error: 'Failed to resolve target corpus records.' }, 500);
      }

      const resolvedIds = Array.from(matchedUploadIds);
      if (resolvedIds.length === 0) {
        return jsonResponse({
          ok: true,
          action: isQualityEnqueueRoute
            ? 'send_to_quality_check'
            : isQualityPromoteRoute
              ? 'move_to_active'
              : 'quality_status',
          in_quality_queue: explicitInQualityQueue,
          quality_status: qualityStatus,
          updated_count: 0,
          updated_batches: [],
        });
      }

      const hasNotes =
        Object.prototype.hasOwnProperty.call(bodyParams, 'quality_notes') ||
        Object.prototype.hasOwnProperty.call(bodyParams, 'qualityNotes') ||
        Object.prototype.hasOwnProperty.call(bodyParams, 'notes');
      const rawNotes =
        bodyParams.quality_notes ?? bodyParams.qualityNotes ?? bodyParams.notes ?? null;
      const cleanNotes =
        typeof rawNotes === 'string' && rawNotes.trim()
          ? rawNotes.trim().slice(0, 1000)
          : null;

      const updatedIdsAll: string[] = [];
      for (let i = 0; i < resolvedIds.length; i += 100) {
        const chunk = resolvedIds.slice(i, i + 100);
        const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc(
          'set_corpus_quality_status_batch',
          {
            p_upload_ids: chunk,
            p_actor_id: keyRecord.created_by,
            p_in_quality_queue: explicitInQualityQueue,
            p_quality_status: qualityStatus,
            p_quality_notes: cleanNotes,
            p_update_notes: hasNotes,
          }
        );
        if (rpcErr) {
          console.error('[corpus-api] Quality Check RPC error:', rpcErr);
          return jsonResponse({ error: 'Failed to update Quality Check status.' }, 500);
        }
        const ids = Array.isArray((rpcData as { updated_ids?: string[] })?.updated_ids)
          ? ((rpcData as { updated_ids: string[] }).updated_ids)
          : [];
        updatedIdsAll.push(...ids);
      }

      let updatedBatches: unknown[] = [];
      if (updatedIdsAll.length > 0) {
        const { data: fetchedUpdated } = await supabaseAdmin
          .from('corpus_uploads')
          .select(CORPUS_UPLOAD_SELECT_FIELDS)
          .in('id', updatedIdsAll.slice(0, 200));
        updatedBatches = (fetchedUpdated ?? []).map((r: CorpusRow) => serializeCorpusSummary(r));
      }

      return jsonResponse({
        ok: true,
        action: isQualityEnqueueRoute
          ? 'send_to_quality_check'
          : isQualityPromoteRoute
            ? 'move_to_active'
            : 'quality_status',
        in_quality_queue: explicitInQualityQueue,
        quality_status: qualityStatus,
        updated_count: updatedIdsAll.length,
        updated_ids: updatedIdsAll,
        updated_batches: updatedBatches,
      });
    }

    // Quality Check Archive Repair / Replacement Endpoint
    // POST|PUT|PATCH /quality-queue/replace or ?action=quality_replace&batch_id=<uuid> (raw application/zip or JSON { archive_base64 })
    if (isQualityReplaceRoute) {
      const contentType = (req.headers.get('content-type') || '').toLowerCase();
      let targetBatchId = (url.searchParams.get('batch_id') || '').trim().toLowerCase();
      let targetUploadId = (url.searchParams.get('upload_id') || '').trim().toLowerCase();
      const seqRaw = (url.searchParams.get('seq') || '').trim();
      let targetSeq = /^\d+$/.test(seqRaw) ? Number(seqRaw) : null;
      let nextQualityStatus = (
        url.searchParams.get('quality_status') ||
        req.headers.get('x-quality-status') ||
        'quality_passed'
      )
        .trim()
        .toLowerCase();
      let nextNotes: string | null =
        url.searchParams.get('notes') ?? req.headers.get('x-quality-notes') ?? null;
      let moveToActiveFlag =
        url.searchParams.get('move_to_active') === '1' ||
        req.headers.get('x-move-to-active') === '1';
      let zipBytes: Uint8Array<ArrayBuffer>;

      if (contentType.includes('application/json')) {
        let bodyParams: Record<string, unknown> = {};
        try {
          bodyParams = JSON.parse(await req.text()) as Record<string, unknown>;
        } catch {
          return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
        }
        if (typeof bodyParams.batch_id === 'string' && bodyParams.batch_id.trim()) {
          targetBatchId = bodyParams.batch_id.trim().toLowerCase();
        }
        if (typeof bodyParams.upload_id === 'string' && bodyParams.upload_id.trim()) {
          targetUploadId = bodyParams.upload_id.trim().toLowerCase();
        }
        if (bodyParams.seq !== undefined && Number.isInteger(Number(bodyParams.seq))) {
          targetSeq = Number(bodyParams.seq);
        }
        if (typeof bodyParams.quality_status === 'string' && bodyParams.quality_status.trim()) {
          nextQualityStatus = bodyParams.quality_status.trim().toLowerCase();
        }
        if (typeof bodyParams.quality_notes === 'string' || typeof bodyParams.notes === 'string') {
          nextNotes = String(bodyParams.quality_notes ?? bodyParams.notes);
        }
        if (typeof bodyParams.move_to_active === 'boolean') {
          moveToActiveFlag = bodyParams.move_to_active;
        }
        const b64 = typeof bodyParams.archive_base64 === 'string' ? bodyParams.archive_base64.trim() : '';
        if (!b64) {
          return jsonResponse({ error: 'archive_base64 is required for JSON replace_archive.' }, 400);
        }
        try {
          const bin = atob(b64);
          zipBytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) zipBytes[i] = bin.charCodeAt(i);
        } catch {
          return jsonResponse({ error: 'Invalid base64 archive payload.' }, 400);
        }
      } else {
        zipBytes = new Uint8Array(await req.arrayBuffer());
      }

      if (!VALID_QUALITY_STATUSES.has(nextQualityStatus)) {
        return jsonResponse(
          { error: 'Invalid quality_status. Allowed: unchecked, in_quality_check, needs_fix, quality_passed.' },
          400
        );
      }
      if (!targetBatchId && !targetUploadId && (!targetSeq || targetSeq < 1)) {
        return jsonResponse({ error: 'Provide batch_id, upload_id, or seq to replace archive.' }, 400);
      }
      if (targetBatchId && !UUID_REGEX.test(targetBatchId)) {
        return jsonResponse({ error: `Invalid batch_id UUID: ${targetBatchId}` }, 400);
      }
      if (targetUploadId && !UUID_REGEX.test(targetUploadId)) {
        return jsonResponse({ error: `Invalid upload_id UUID: ${targetUploadId}` }, 400);
      }
      if (zipBytes.length === 0 || zipBytes.length > MAX_ARCHIVE_BYTES) {
        return jsonResponse(
          { error: `Archive size must be between 1 and ${MAX_ARCHIVE_BYTES} bytes.` },
          400
        );
      }
      if (zipBytes.length < 22 || zipBytes[0] !== 0x50 || zipBytes[1] !== 0x4b) {
        return jsonResponse({ error: 'Replacement payload must be a valid .zip archive.' }, 400);
      }

      let lookupQuery = supabaseAdmin
        .from('corpus_uploads')
        .select(CORPUS_UPLOAD_SELECT_FIELDS)
        .eq('is_trashed', false)
        .neq('status', 'failed');
      if (targetUploadId) lookupQuery = lookupQuery.eq('id', targetUploadId);
      else if (targetBatchId) lookupQuery = lookupQuery.eq('batch_id', targetBatchId);
      else if (targetSeq) lookupQuery = lookupQuery.eq('corpus_seq', targetSeq);

      // A batch_id can match several uploads; never guess which one to overwrite.
      const { data: targetRowsData, error: targetLookupErr } = await lookupQuery.limit(2);
      if (targetLookupErr) {
        return jsonResponse({ error: targetLookupErr.message }, 500);
      }
      const targetRows = (targetRowsData ?? []) as CorpusRow[];
      if (targetRows.length === 0) {
        return jsonResponse({ error: 'Target active corpus archive not found.' }, 404);
      }
      if (targetRows.length > 1) {
        return jsonResponse(
          { error: 'batch_id matches more than one archive; pass upload_id or corpus_seq instead.' },
          409
        );
      }
      const targetRow = targetRows[0];
      if (!isSafeStoragePath(targetRow.storage_path)) {
        return jsonResponse({ error: 'Invalid target storage_path.' }, 500);
      }

      const newSha256 = await sha256BytesHex(zipBytes);
      const newContentSha256 = await computeCanonicalZipContentSha256(zipBytes);

      // Keep the current bytes so a failed metadata update can be undone.
      const { data: previousBlob, error: previousErr } = await archiveStorage(supabaseAdmin)
        .download(targetRow.storage_path);
      if (previousErr || !previousBlob) {
        return jsonResponse(
          { error: `Could not back up current archive before replacing it: ${previousErr?.message || 'not found'}` },
          500
        );
      }
      const previousBytes = new Uint8Array(await previousBlob.arrayBuffer());
      const restorePrevious = () =>
        archiveStorage(supabaseAdmin)
          .upload(targetRow.storage_path, previousBytes, { contentType: 'application/zip', upsert: true })
          .catch(() => null);

      const { error: uploadErr } = await archiveStorage(supabaseAdmin)
        .upload(targetRow.storage_path, zipBytes, {
          contentType: 'application/zip',
          upsert: true,
        });
      if (uploadErr) {
        return jsonResponse({ error: `Storage overwrite failed: ${uploadErr.message}` }, 500);
      }

      const nowIso = new Date().toISOString();
      const cleanNotes =
        typeof nextNotes === 'string' && nextNotes.trim() ? nextNotes.trim().slice(0, 1000) : null;
      const updatePatch: Record<string, unknown> = {
        sha256: newSha256,
        ...(newContentSha256 ? { content_sha256: newContentSha256 } : {}),
        file_size_bytes: zipBytes.length,
        quality_status: nextQualityStatus,
        in_quality_queue: moveToActiveFlag ? false : targetRow.in_quality_queue,
        quality_checked_at: nowIso,
        quality_checked_by: keyRecord.created_by,
        updated_at: nowIso,
      };
      if (cleanNotes !== null) {
        updatePatch.quality_notes = cleanNotes;
      }

      const { data: updatedRowData, error: updateErr } = await supabaseAdmin
        .from('corpus_uploads')
        .update(updatePatch)
        .eq('id', targetRow.id)
        // Fails (no row) if a concurrent alignment moved the archive meanwhile.
        .eq('storage_path', targetRow.storage_path)
        .select(CORPUS_UPLOAD_SELECT_FIELDS)
        .maybeSingle();
      if (updateErr || !updatedRowData) {
        await restorePrevious();
        return jsonResponse(
          {
            error:
              updateErr?.message ||
              'Archive changed while replacing it; previous archive restored. Retry the replace.',
          },
          updateErr ? 500 : 409
        );
      }

      await supabaseAdmin
        .from('corpus_index_batches')
        .update({ candidate_sha256: newSha256, reconciled_at: nowIso })
        .eq('batch_id', targetRow.batch_id);

      // The server's check was of the old bytes. Without it the new ones stay out of training until they are checked.
      const { error: screenErr } = await supabaseAdmin.from('corpus_upload_screens').delete().eq('upload_id', targetRow.id);
      if (screenErr) console.error('[corpus-api] Forgetting the old check failed:', screenErr.message);

      await supabaseAdmin.from('corpus_intake_events').insert({
        batch_id: targetRow.batch_id,
        event_type: 'quality_archive_replaced',
        actor_id: keyRecord.created_by,
        source_sha256: newSha256,
        payload: {
          upload_id: targetRow.id,
          corpus_seq: targetRow.corpus_seq,
          previous_sha256: targetRow.sha256 ?? null,
          new_sha256: newSha256,
          file_size_bytes: zipBytes.length,
          quality_status: nextQualityStatus,
          in_quality_queue: moveToActiveFlag ? false : targetRow.in_quality_queue,
        },
      });

      return jsonResponse({
        ok: true,
        action: 'replace_archive',
        ...serializeCorpusSummary(updatedRowData as CorpusRow, undefined, null, true),
      });
    }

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

      const { repairedSerials, rows: allRows } = await repairMissingAndDuplicateSerials(supabaseAdmin);

      const missingShaRows = allRows.filter(
        (r) => typeof r.sha256 !== 'string' || r.sha256.length !== 64
      );
      let backfilledSha = 0;
      const shaErrors: { batch_id: string; error: string }[] = [];
      const targetShaRows = missingShaRows.slice(0, batchLimit);
      const SHA_CONCURRENCY = Math.min(8, Math.max(targetShaRows.length, 1));
      let shaCursor = 0;

      await Promise.all(
        Array.from({ length: SHA_CONCURRENCY }, async () => {
          while (shaCursor < targetShaRows.length) {
            const row = targetShaRows[shaCursor++];
            if (!row) continue;
            let { data: blob, error: dlErr } = await archiveStorage(supabaseAdmin)
              .download(row.storage_path);
            let resolvedPath = row.storage_path;
            if ((dlErr || !blob) && row.uploaded_by && typeof row.corpus_seq === 'number' && row.corpus_seq > 0) {
              const serialName = formatSerialFilename(row.corpus_seq);
              if (serialName) {
                const canonicalPath = `${row.uploaded_by}/${serialName}`;
                // Only adopt the canonical slot if no other row owns that object; after
                // renumbering it can hold a different archive.
                const { data: otherHolders, error: holderErr } = await supabaseAdmin
                  .from('corpus_uploads')
                  .select('id')
                  .eq('storage_path', canonicalPath)
                  .neq('id', row.id)
                  .limit(1);
                const slotOwnedByOther = Boolean(holderErr) || (otherHolders ?? []).length > 0;
                const retryDl = slotOwnedByOther
                  ? { data: null, error: null }
                  : await archiveStorage(supabaseAdmin).download(canonicalPath);
                if (!retryDl.error && retryDl.data) {
                  blob = retryDl.data;
                  dlErr = null;
                  resolvedPath = canonicalPath;
                }
              }
            }
            if (dlErr || !blob) {
              shaErrors.push({ batch_id: row.batch_id, error: dlErr?.message || 'Download failed' });
              continue;
            }
            const rawBytes = new Uint8Array(await blob.arrayBuffer());
            const computed = await sha256BytesHex(rawBytes);
            const contentDigest = !row.content_sha256
              ? await computeCanonicalZipContentSha256(rawBytes)
              : row.content_sha256;
            const updateFields: Record<string, unknown> = { sha256: computed };
            if (contentDigest && !row.content_sha256) {
              updateFields.content_sha256 = contentDigest;
            }
            if (resolvedPath !== row.storage_path) {
              updateFields.storage_path = resolvedPath;
            }
            const { error: saveErr } = await supabaseAdmin
              .from('corpus_uploads')
              .update(updateFields)
              .eq('id', row.id);
            if (saveErr) {
              shaErrors.push({ batch_id: row.batch_id, error: saveErr.message });
            } else {
              backfilledSha += 1;
            }
          }
        })
      );

      return jsonResponse({
        ok: true,
        total_published: allRows.length,
        repaired_serials: repairedSerials,
        backfilled_sha256: backfilledSha,
        remaining_sha256: Math.max(0, missingShaRows.length - backfilledSha),
        errors: shaErrors,
      });
    }

    // Aggregate stats (prefer single-pass SQL RPC to avoid O(N) Edge JS row pagination)
    if (subPath === '/stats' || (!subPath && actionParam === 'stats')) {
      let totalCount = 0;
      let qualityCheckCount = 0;
      let qualityInReviewCount = 0;
      let qualityNeedsFixCount = 0;
      let qualityPassedCount = 0;
      let trainingQueueCount = 0;
      let queuedCount = 0;
      let processingCount = 0;
      let completedCount = 0;
      let trashedCount = 0;
      let indexedSeqCount = 0;
      let missingSha256Count = 0;
      let highestCorpusSeq: number | null = null;
      let totalSizeBytes = 0;
      let duplicateSeqCount = 0;
      let failedCount = 0;
      let usedStatsRpc = false;

      try {
        const { data: rpcStats, error: rpcStatsErr } = await supabaseAdmin.rpc(
          'get_corpus_upload_stats',
          { p_dataset_name: datasetName || null }
        );
        if (!rpcStatsErr && rpcStats && typeof rpcStats === 'object') {
          const s = rpcStats as {
            total_count?: number;
            quality_check_count?: number;
            quality_in_review_count?: number;
            quality_needs_fix_count?: number;
            quality_passed_count?: number;
            training_queue_count?: number;
            queued_count?: number;
            processing_count?: number;
            completed_count?: number;
            trashed_count?: number;
            failed_count?: number;
            indexed_seq_count?: number;
            duplicate_seq_count?: number;
            missing_sha256_count?: number;
            highest_corpus_seq?: number | null;
            total_size_bytes?: number;
          };
          totalCount = Number(s.total_count ?? 0);
          qualityCheckCount = Number(s.quality_check_count ?? 0);
          qualityInReviewCount = Number(s.quality_in_review_count ?? 0);
          qualityNeedsFixCount = Number(s.quality_needs_fix_count ?? 0);
          qualityPassedCount = Number(s.quality_passed_count ?? 0);
          trainingQueueCount = Number(s.training_queue_count ?? 0);
          queuedCount = Number(s.queued_count ?? 0);
          processingCount = Number(s.processing_count ?? 0);
          completedCount = Number(s.completed_count ?? 0);
          trashedCount = Number(s.trashed_count ?? 0);
          failedCount = Number(s.failed_count ?? 0);
          indexedSeqCount = Number(s.indexed_seq_count ?? 0);
          duplicateSeqCount = Number(s.duplicate_seq_count ?? 0);
          missingSha256Count = Number(s.missing_sha256_count ?? 0);
          highestCorpusSeq =
            typeof s.highest_corpus_seq === 'number' ? s.highest_corpus_seq : null;
          totalSizeBytes = Number(s.total_size_bytes ?? 0);
          usedStatsRpc = true;
        }
      } catch {
        // Fallback below if RPC is not installed yet
      }

      if (!usedStatsRpc) {
        const seqSeen = new Map<number, number>();
        const pageSize = 1000;
        let from = 0;

        while (true) {
          let statsQuery = supabaseAdmin
            .from('corpus_uploads')
            .select('corpus_seq, file_size_bytes, sha256, status, training_status')
            .eq('is_trashed', false)
            .neq('status', 'failed')
            .order('created_at', { ascending: true })
            .order('id', { ascending: true })
            .range(from, from + pageSize - 1);

          if (datasetName) {
            statsQuery = statsQuery.eq('dataset_name', datasetName);
          }

          const { data: batch, error: statsError } = await statsQuery;
          if (statsError) {
            console.error('[corpus-api] Stats query error:', statsError);
            return jsonResponse({ error: 'Failed to aggregate corpus statistics.' }, 500);
          }

          const rows = (batch ?? []) as {
            corpus_seq: number | null;
            file_size_bytes: number | null;
            sha256?: string | null;
            status?: string | null;
            training_status?: string | null;
          }[];
          for (const row of rows) {
            totalCount += 1;
            if (row.training_status === 'in_training') {
              trainingQueueCount += 1;
            }
            if (row.status === 'queued' && row.training_status !== 'in_training') {
              queuedCount += 1;
            } else if (row.status === 'processing' || row.training_status === 'in_training') {
              processingCount += 1;
            } else if (row.status === 'completed' || row.training_status === 'completed') {
              completedCount += 1;
            }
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

        let failedCountQuery = supabaseAdmin
          .from('corpus_uploads')
          .select('id', { count: 'exact', head: true })
          .eq('is_trashed', false)
          .eq('status', 'failed');
        if (datasetName) {
          failedCountQuery = failedCountQuery.eq('dataset_name', datasetName);
        }
        const { count: failedCountRaw } = await failedCountQuery;
        failedCount = typeof failedCountRaw === 'number' ? failedCountRaw : 0;

        for (const count of seqSeen.values()) {
          if (count > 1) duplicateSeqCount += count - 1;
        }
      }

      let storageAudit: Record<string, unknown> | null = null;
      try {
        const { data: rpcAudit, error: rpcAuditErr } = await supabaseAdmin.rpc('get_corpus_storage_audit');
        if (!rpcAuditErr && rpcAudit && typeof rpcAudit === 'object') {
          const auditObj = rpcAudit as {
            storage_objects_count?: number;
            indexed_archives_count?: number;
            missing_from_storage?: unknown[];
            orphaned_storage_objects?: unknown[];
          };
          storageAudit = {
            storage_objects_count: auditObj.storage_objects_count ?? null,
            indexed_archives_count: auditObj.indexed_archives_count ?? null,
            missing_from_storage_count: Array.isArray(auditObj.missing_from_storage)
              ? auditObj.missing_from_storage.length
              : 0,
            orphaned_storage_objects_count: Array.isArray(auditObj.orphaned_storage_objects)
              ? auditObj.orphaned_storage_objects.length
              : 0,
          };
        }
      } catch {
        // Fallback to reconciliation state row below
      }

      if (!storageAudit) {
        const { data: recState } = await supabaseAdmin
          .from('corpus_reconciliation_state')
          .select('index_status, storage_objects_count, indexed_archives_count, missing_archives, unindexed_archives, removed_archives, audit_summary')
          .eq('id', 'primary')
          .maybeSingle();
        if (recState) {
          storageAudit = {
            index_status: recState.index_status,
            storage_objects_count: recState.storage_objects_count,
            indexed_archives_count: recState.indexed_archives_count,
            missing_from_storage_count: Array.isArray(recState.missing_archives)
              ? recState.missing_archives.length
              : 0,
            unindexed_archives_count: Array.isArray(recState.unindexed_archives)
              ? recState.unindexed_archives.length
              : 0,
            removed_archives_count: Array.isArray(recState.removed_archives)
              ? recState.removed_archives.length
              : 0,
          };
        }
      }

      let r12MixStats: Record<string, unknown> | null = null;
      try {
        const { data: mixData, error: mixErr } = await supabaseAdmin.rpc('get_corpus_r12_mix_stats');
        if (!mixErr && mixData && typeof mixData === 'object') {
          r12MixStats = mixData as Record<string, unknown>;
        }
      } catch {
        // Ignore if mix RPC is unavailable
      }

      return jsonResponse({
        total_count: totalCount,
        quality_check_count: qualityCheckCount,
        quality_in_review_count: qualityInReviewCount,
        quality_needs_fix_count: qualityNeedsFixCount,
        quality_passed_count: qualityPassedCount,
        training_queue_count: trainingQueueCount,
        queued_count: queuedCount,
        processing_count: processingCount,
        completed_count: completedCount,
        trashed_count: trashedCount,
        all_uploads_count: totalCount + failedCount,
        failed_count: failedCount,
        indexed_seq_count: indexedSeqCount,
        missing_seq_count: totalCount - indexedSeqCount,
        duplicate_seq_count: duplicateSeqCount,
        missing_sha256_count: missingSha256Count,
        highest_corpus_seq: highestCorpusSeq,
        total_size_bytes: totalSizeBytes,
        total_size_kb: Number((totalSizeBytes / 1024).toFixed(2)),
        ...(storageAudit ? { reconciliation: storageAudit } : {}),
        ...(r12MixStats ? { r12_mix_stats: r12MixStats } : {}),
      });
    }

    // Audit Reference ZIP Retrieval (GET /audit-reference | /quality-queue/reference | ?action=audit_reference|quality_reference)
    if (
      subPath === '/audit-reference' ||
      subPath === '/quality-queue/reference' ||
      (!subPath &&
        (actionParam === 'audit_reference' ||
          actionParam === 'quality_reference' ||
          actionParam === 'reference'))
    ) {
      const reference = await fetchActiveAuditReference(supabaseAdmin, expiresIn);
      return jsonResponse({
        ok: true,
        reference,
      });
    }

    // List corpora or pull dedicated Quality Check / Training Queue
    // - /training-queue or ?action=training_queue -> strictly active non-trashed queued/processing training batches
    // - /corpora or ?action=list -> general listing & testing across batches (supports ?status=all|queued|...)
    const trashedParam = url.searchParams.get('trashed')?.trim().toLowerCase() || '';
    const includeTrashedParam = url.searchParams.get('include_trashed')?.trim().toLowerCase() || '';
    const onlyTrashed = trashedParam === '1' || trashedParam === 'true';
    const includeTrashed =
      onlyTrashed || includeTrashedParam === '1' || includeTrashedParam === 'true';

    const isTrainingQueueRoute =
      subPath === '/training-queue' ||
      (!subPath &&
        (actionParam === 'training_queue' ||
          actionParam === 'training-queue' ||
          actionParam === 'queue'));
    const isQualityQueueRoute =
      subPath === '/quality-queue' ||
      (!subPath &&
        (actionParam === 'quality_queue' ||
          actionParam === 'quality-queue' ||
          actionParam === 'quality_check' ||
          actionParam === 'quality-check'));
    const isListRoute = subPath === '/corpora' || (!subPath && actionParam === 'list');

    if (isTrainingQueueRoute || isQualityQueueRoute || isListRoute) {
      const contributorParam = url.searchParams.get('contributor')?.trim() || '';
      const orderParam = url.searchParams.get('order')?.trim().toLowerCase() || 'asc';
      const ascending = orderParam !== 'desc';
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
      const decodedCursor = cursorParam ? decodeCursor(cursorParam) : null;
      if (cursorParam && decodedCursor === null) {
        return jsonResponse({ error: 'Invalid cursor parameter.' }, 400);
      }
      if (decodedCursor?.o && decodedCursor.o !== (ascending ? 'asc' : 'desc')) {
        return jsonResponse({ error: 'order parameter does not match the pagination cursor.' }, 400);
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

      // Resolve status/queue scope cleanly
      const queueParam = url.searchParams.get('queue')?.trim().toLowerCase() || '';
      const rawStatusParam = url.searchParams.get('status')?.trim().toLowerCase() || '';
      const rawQualityStatusParam =
        url.searchParams.get('quality_status')?.trim().toLowerCase() || '';
      const allStatusesFlag = url.searchParams.get('all_statuses')?.trim() === '1';

      let statusFilterList: string[] | null = null;
      let qualityStatusFilterList: string[] | null = null;
      let includeFailedRows = false;
      let resolvedListMode: 'quality_queue' | 'training_queue' | 'all_batches' | 'list' = 'list';

      if (
        isQualityQueueRoute ||
        queueParam === 'quality_check' ||
        queueParam === 'quality-check' ||
        queueParam === 'quality'
      ) {
        resolvedListMode = 'quality_queue';
        statusFilterList = null;
      } else if (isTrainingQueueRoute || queueParam === 'training') {
        resolvedListMode = 'training_queue';
        statusFilterList = null;
      } else if (rawStatusParam === 'all' || allStatusesFlag) {
        resolvedListMode = 'all_batches';
        statusFilterList = null; // All non-failed unless include_failed=1
        includeFailedRows = url.searchParams.get('include_failed')?.trim() === '1';
      } else if (
        rawStatusParam === 'training_queue' ||
        rawStatusParam === 'training' ||
        rawStatusParam === 'in_training'
      ) {
        resolvedListMode = 'training_queue';
        statusFilterList = null;
      } else if (
        rawStatusParam === 'quality_queue' ||
        rawStatusParam === 'quality_check'
      ) {
        resolvedListMode = 'quality_queue';
        statusFilterList = null;
      } else if (rawStatusParam) {
        const requested = Array.from(
          new Set(
            rawStatusParam
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          )
        );
        for (const st of requested) {
          if (!VALID_UPLOAD_STATUSES.has(st)) {
            return jsonResponse(
              {
                error: `Invalid status filter "${st}". Allowed: queued, processing, in_training, quality_check, completed, failed, all, training_queue.`,
              },
              400
            );
          }
        }
        statusFilterList = requested;
        includeFailedRows = requested.includes('failed');
      }

      if (rawQualityStatusParam && rawQualityStatusParam !== 'all') {
        const requestedQ = Array.from(
          new Set(
            rawQualityStatusParam
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          )
        );
        for (const qs of requestedQ) {
          if (!VALID_QUALITY_STATUSES.has(qs)) {
            return jsonResponse(
              {
                error: `Invalid quality_status filter "${qs}". Allowed: unchecked, in_quality_check, needs_fix, quality_passed, all.`,
              },
              400
            );
          }
        }
        qualityStatusFilterList = requestedQ;
      }

      const batchIdsRaw = url.searchParams.get('batch_ids')?.trim() || '';
      let explicitBatchIds: string[] | null = null;
      if (batchIdsRaw) {
        explicitBatchIds = Array.from(
          new Set(
            batchIdsRaw
              .split(',')
              .map((s) => s.trim().toLowerCase())
              .filter(Boolean)
          )
        ).slice(0, 100);
        for (const id of explicitBatchIds) {
          if (!UUID_REGEX.test(id)) {
            return jsonResponse({ error: `Invalid batch_id in batch_ids: ${id}` }, 400);
          }
        }
      }

      const seqsRaw = url.searchParams.get('seqs')?.trim() || '';
      let explicitSeqs: number[] | null = null;
      if (seqsRaw) {
        explicitSeqs = Array.from(
          new Set(
            seqsRaw
              .split(',')
              .map((s) => Number(s.trim()))
              .filter((n) => Number.isInteger(n) && n >= 1)
          )
        ).slice(0, 100);
        if (explicitSeqs.length === 0) {
          return jsonResponse({ error: 'seqs must contain valid positive integers.' }, 400);
        }
      }

      const contributorLookup = await loadContributorDirectory(supabaseAdmin);
      let contributorIds: string[] | null = null;
      if (contributorParam) {
        contributorIds = matchContributorIds(contributorLookup, contributorParam);
        if (contributorIds.length === 0) {
          return jsonResponse({
            mode: resolvedListMode,
            statuses: statusFilterList ?? ['queued', 'processing', 'completed'],
            count: 0,
            total_count: 0,
            limit,
            offset: decodedCursor !== null ? null : offset,
            has_more: false,
            next_offset: null,
            next_cursor: null,
            end_cursor: null,
            corpora: [],
          });
        }
      }

      // Ensure any non-failed rows missing a valid corpus_seq are assigned sequentially before listing
      const { count: unnumberedCount } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id', { count: 'exact', head: true })
        .eq('is_trashed', false)
        .neq('status', 'failed')
        .or('corpus_seq.is.null,corpus_seq.lt.1');
      if (typeof unnumberedCount === 'number' && unnumberedCount > 0) {
        await repairMissingAndDuplicateSerials(supabaseAdmin);
      }

      let countQuery = supabaseAdmin
        .from('corpus_uploads')
        .select('id', { count: 'exact', head: true });

      let listQuery = supabaseAdmin
        .from('corpus_uploads')
        .select(CORPUS_UPLOAD_SELECT_FIELDS)
        .order('corpus_seq', { ascending })
        .order('created_at', { ascending })
        .order('id', { ascending });

      // Failed and trashed rows have no corpus_seq, so keyset cursors (which page on it)
      // cannot walk them; those listings use offset pagination only.
      const cursorPagingSupported = !includeFailedRows && !includeTrashed;
      if (decodedCursor !== null && !cursorPagingSupported) {
        return jsonResponse(
          { error: 'cursor pagination is not available when failed or trashed archives are included; use offset.' },
          400
        );
      }

      if (!includeFailedRows) {
        countQuery = countQuery.neq('status', 'failed');
        listQuery = listQuery.neq('status', 'failed');
        if (includeTrashed) {
          // Rows trashed before serials became permanent have no corpus_seq; keep them while requiring a serial on active ones.
          countQuery = countQuery.or('is_trashed.eq.true,corpus_seq.gte.1');
          listQuery = listQuery.or('is_trashed.eq.true,corpus_seq.gte.1');
        } else {
          countQuery = countQuery.not('corpus_seq', 'is', null).gte('corpus_seq', 1);
          listQuery = listQuery.not('corpus_seq', 'is', null).gte('corpus_seq', 1);
        }
      }

      if (statusFilterList && statusFilterList.length > 0) {
        countQuery = countQuery.in('status', statusFilterList);
        listQuery = listQuery.in('status', statusFilterList);
      }

      if (qualityStatusFilterList && qualityStatusFilterList.length > 0) {
        countQuery = countQuery.in('quality_status', qualityStatusFilterList);
        listQuery = listQuery.in('quality_status', qualityStatusFilterList);
      }

      // Quality Check Queue strictly enforces is_trashed = false and in_quality_queue = true
      // Training Queue strictly enforces is_trashed = false, in_quality_queue = false, and training_status = 'in_training'
      if (resolvedListMode === 'quality_queue') {
        countQuery = countQuery.eq('is_trashed', false).eq('in_quality_queue', true);
        listQuery = listQuery.eq('is_trashed', false).eq('in_quality_queue', true);
      } else if (resolvedListMode === 'training_queue') {
        countQuery = countQuery
          .eq('is_trashed', false)
          .eq('in_quality_queue', false)
          .eq('training_status', 'in_training');
        listQuery = listQuery
          .eq('is_trashed', false)
          .eq('in_quality_queue', false)
          .eq('training_status', 'in_training');
      } else if (onlyTrashed) {
        countQuery = countQuery.eq('is_trashed', true);
        listQuery = listQuery.eq('is_trashed', true);
      } else if (!includeTrashed) {
        countQuery = countQuery.eq('is_trashed', false);
        listQuery = listQuery.eq('is_trashed', false);
      }

      if (explicitBatchIds && explicitBatchIds.length > 0) {
        countQuery = countQuery.in('batch_id', explicitBatchIds);
        listQuery = listQuery.in('batch_id', explicitBatchIds);
      }
      if (explicitSeqs && explicitSeqs.length > 0) {
        countQuery = countQuery.in('corpus_seq', explicitSeqs);
        listQuery = listQuery.in('corpus_seq', explicitSeqs);
      }

      if (datasetName) {
        countQuery = countQuery.eq('dataset_name', datasetName);
        listQuery = listQuery.eq('dataset_name', datasetName);
      }
      if (contributorIds) {
        countQuery = countQuery.in('uploaded_by', contributorIds);
        listQuery = listQuery.in('uploaded_by', contributorIds);
      }
      if (afterSeq !== null) {
        countQuery = countQuery.gt('corpus_seq', afterSeq);
        listQuery = listQuery.gt('corpus_seq', afterSeq);
      }
      if (decodedCursor !== null) {
        listQuery = applyKeysetCursorFilter(listQuery, decodedCursor, ascending).limit(limit + 1);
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
        cursorPagingSupported && lastRow && typeof lastRow.corpus_seq === 'number'
          ? encodeCursor(lastRow.corpus_seq, lastRow.created_at, lastRow.id, ascending ? 'asc' : 'desc')
          : null;

      const includeUrlsParam = url.searchParams.get('include_urls')?.trim().toLowerCase();
      const shouldIncludeUrls =
        includeUrlsParam === '1' ||
        includeUrlsParam === 'true' ||
        (resolvedListMode === 'quality_queue' && includeUrlsParam !== '0' && includeUrlsParam !== 'false');

      const signedUrlByPath = new Map<string, string>();
      if (shouldIncludeUrls && pageRows.length > 0) {
        const paths = Array.from(
          new Set(pageRows.map((r) => r.storage_path).filter((p) => isSafeStoragePath(p)))
        );
        if (paths.length > 0) {
          try {
            const { data: signedEntries } = await archiveStorage(supabaseAdmin, archiveAudit)
              .createSignedUrls(paths, expiresIn);
            if (Array.isArray(signedEntries)) {
              for (const entry of signedEntries as { path?: string | null; signedUrl?: string | null }[]) {
                if (entry?.path && entry?.signedUrl) {
                  signedUrlByPath.set(entry.path, entry.signedUrl);
                }
              }
            }
          } catch {
            // Leave individual download_url fields omitted if signing fails
          }
        }
      }

      let referenceArchiveSummary: Awaited<ReturnType<typeof fetchActiveAuditReference>> = null;
      if (
        resolvedListMode === 'quality_queue' ||
        url.searchParams.get('include_reference')?.trim() === '1'
      ) {
        try {
          referenceArchiveSummary = await fetchActiveAuditReference(supabaseAdmin, expiresIn);
        } catch {
          referenceArchiveSummary = null;
        }
      }

      return jsonResponse({
        mode: resolvedListMode,
        statuses:
          resolvedListMode === 'quality_queue'
            ? qualityStatusFilterList ?? ['in_quality_check', 'needs_fix', 'quality_passed']
            : resolvedListMode === 'training_queue'
              ? ['in_training']
              : statusFilterList ??
                (includeFailedRows
                  ? ['queued', 'processing', 'completed', 'failed']
                  : ['queued', 'processing', 'completed']),
        count: pageRows.length,
        total_count: typeof totalCount === 'number' ? totalCount : pageRows.length,
        limit,
        offset: decodedCursor !== null ? null : offset,
        has_more: hasMore,
        next_offset: decodedCursor === null && hasMore ? offset + pageRows.length : null,
        next_cursor: hasMore ? endCursor : null,
        end_cursor: endCursor,
        ...(resolvedListMode === 'quality_queue' || url.searchParams.get('include_reference')?.trim() === '1'
          ? { reference: referenceArchiveSummary }
          : {}),
        corpora: pageRows.map((r) => {
          const urlStr = shouldIncludeUrls ? signedUrlByPath.get(r.storage_path) : undefined;
          return serializeCorpusSummary(
            r,
            contributorLookup,
            urlStr ? { downloadUrl: urlStr, expiresInSeconds: expiresIn } : null,
            resolvedListMode === 'quality_queue' || shouldIncludeUrls
          );
        }),
      });
    }

    // Quality & Augmentation Audit Comparison (CLI key authenticated)
    if (
      subPath === '/audit' ||
      subPath === '/corpora/audit' ||
      (!subPath && (actionParam === 'audit' || actionParam === 'compare'))
    ) {
      const targetParam = url.searchParams.get('target')?.trim() || '';
      const baselineParam = url.searchParams.get('baseline')?.trim() || '';
      const targetIdsRaw = url.searchParams.get('target_ids')?.trim() || '';
      const baselineIdsRaw = url.searchParams.get('baseline_ids')?.trim() || '';
      const targetSeqsRaw = url.searchParams.get('target_seqs')?.trim() || '';
      const baselineSeqsRaw = url.searchParams.get('baseline_seqs')?.trim() || '';
      const auditQueueParam = (url.searchParams.get('queue') || '').trim().toLowerCase();
      const targetInQualityCheck =
        auditQueueParam === 'quality_check' ||
        auditQueueParam === 'quality-check' ||
        url.searchParams.get('target_quality_check')?.trim() === '1';

      if (!targetParam && !targetIdsRaw && !targetSeqsRaw && !targetInQualityCheck) {
        return jsonResponse(
          { error: 'Provide target (contributor name/email/UUID), target_ids, target_seqs, or queue=quality_check.' },
          400
        );
      }

      const targetLimit = Math.min(
        Math.max(parseNonNegativeInt(url.searchParams.get('limit') ?? url.searchParams.get('target_limit'), 5) || 5, 1),
        15
      );
      const baselineLimit = Math.min(
        Math.max(parseNonNegativeInt(url.searchParams.get('baseline_limit'), 5) || 5, 1),
        15
      );
      const offset = parseNonNegativeInt(url.searchParams.get('offset') ?? url.searchParams.get('target_offset'), 0) ?? 0;
      const samples = Math.min(
        Math.max(parseNonNegativeInt(url.searchParams.get('samples'), 5) || 5, 1),
        20
      );

      const contributorLookup = await loadContributorDirectory(supabaseAdmin);

      const parseCsv = (raw: string) =>
        raw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 100);

      let targetMatchedIds: string[] | null = null;
      if (targetParam) {
        targetMatchedIds = matchContributorIds(contributorLookup, targetParam);
        if (targetMatchedIds.length === 0) {
          return jsonResponse({ error: `No contributor matched target="${targetParam}".` }, 404);
        }
      }

      let baselineMatchedIds: string[] | null = null;
      if (baselineParam) {
        baselineMatchedIds = matchContributorIds(contributorLookup, baselineParam);
        if (baselineMatchedIds.length === 0) {
          return jsonResponse({ error: `No contributor matched baseline="${baselineParam}".` }, 404);
        }
      }

      let targetQuery = supabaseAdmin
        .from('corpus_uploads')
        .select(CORPUS_UPLOAD_SELECT_FIELDS, { count: 'exact' })
        .eq('is_trashed', false)
        .neq('status', 'failed')
        .not('corpus_seq', 'is', null)
        .gte('corpus_seq', 1)
        .order('corpus_seq', { ascending: false })
        .range(offset, offset + targetLimit - 1);

      if (targetMatchedIds) targetQuery = targetQuery.in('uploaded_by', targetMatchedIds);
      if (targetInQualityCheck) targetQuery = targetQuery.eq('in_quality_queue', true);
      // A selector that was given but has no valid value must not widen the audit to everything.
      if (targetIdsRaw) {
        const uuids = parseCsv(targetIdsRaw).filter((s) => UUID_REGEX.test(s));
        if (uuids.length === 0) {
          return jsonResponse({ error: 'target_ids must contain valid upload UUIDs.' }, 400);
        }
        targetQuery = targetQuery.in('id', uuids);
      }
      if (targetSeqsRaw) {
        const seqs = parseCsv(targetSeqsRaw)
          .map((s) => Number(s))
          .filter((n) => Number.isInteger(n) && n >= 1);
        if (seqs.length === 0) {
          return jsonResponse({ error: 'target_seqs must contain positive integers.' }, 400);
        }
        targetQuery = targetQuery.in('corpus_seq', seqs);
      }

      let baselineQuery = supabaseAdmin
        .from('corpus_uploads')
        .select(CORPUS_UPLOAD_SELECT_FIELDS, { count: 'exact' })
        .eq('is_trashed', false)
        .neq('status', 'failed')
        .not('corpus_seq', 'is', null)
        .gte('corpus_seq', 1)
        .order('corpus_seq', { ascending: true })
        .range(0, baselineLimit - 1);

      if (baselineMatchedIds) {
        baselineQuery = baselineQuery.in('uploaded_by', baselineMatchedIds);
      } else if (!baselineIdsRaw && !baselineSeqsRaw && targetMatchedIds) {
        // Default baseline: earliest published archives from other contributors
        for (const tid of targetMatchedIds) {
          baselineQuery = baselineQuery.neq('uploaded_by', tid);
        }
      } else if (!baselineIdsRaw && !baselineSeqsRaw && targetInQualityCheck) {
        baselineQuery = baselineQuery.eq('in_quality_queue', false);
      }
      // A selector that was given but has no valid value must not widen the audit to everything.
      if (baselineIdsRaw) {
        const uuids = parseCsv(baselineIdsRaw).filter((s) => UUID_REGEX.test(s));
        if (uuids.length === 0) {
          return jsonResponse({ error: 'baseline_ids must contain valid upload UUIDs.' }, 400);
        }
        baselineQuery = baselineQuery.in('id', uuids);
      }
      if (baselineSeqsRaw) {
        const seqs = parseCsv(baselineSeqsRaw)
          .map((s) => Number(s))
          .filter((n) => Number.isInteger(n) && n >= 1);
        if (seqs.length === 0) {
          return jsonResponse({ error: 'baseline_seqs must contain positive integers.' }, 400);
        }
        baselineQuery = baselineQuery.in('corpus_seq', seqs);
      }

      const useReferenceFlag = url.searchParams.get('use_reference')?.trim() === '1';
      let activeAuditReference: Awaited<ReturnType<typeof fetchActiveAuditReference>> = null;
      if (
        (useReferenceFlag || (targetInQualityCheck && !baselineParam && !baselineIdsRaw && !baselineSeqsRaw))
      ) {
        try {
          activeAuditReference = await fetchActiveAuditReference(supabaseAdmin, expiresIn);
        } catch {
          activeAuditReference = null;
        }
      }

      const [
        { data: targetRowsData, count: targetTotalCount, error: targetErr },
        { data: baselineRowsData, count: baselineTotalCount, error: baselineErr },
      ] = await Promise.all([
        targetQuery,
        activeAuditReference
          ? Promise.resolve({ data: [], count: 1, error: null })
          : baselineQuery,
      ]);

      if (targetErr) return jsonResponse({ error: targetErr.message }, 500);
      if (baselineErr) return jsonResponse({ error: baselineErr.message }, 500);

      const targetRows = (targetRowsData ?? []) as CorpusRow[];
      const baselineRows = (baselineRowsData ?? []) as CorpusRow[];

      const downloadAndInspectList = async (rows: CorpusRow[]) => {
        const out = [];
        for (let i = 0; i < rows.length; i += 5) {
          const slice = rows.slice(i, i + 5);
          const batchResults = await Promise.all(
            slice.map(async (row) => {
              const contrib = row.uploaded_by ? contributorLookup.get(row.uploaded_by) : undefined;
              const meta = {
                id: row.id,
                corpus_seq: row.corpus_seq,
                batch_id: row.batch_id,
                original_filename: row.original_filename,
                contributor_name: contrib?.full_name ?? null,
                contributor_email: contrib?.email ?? null,
                uploaded_by: row.uploaded_by ?? null,
                file_size_bytes: row.file_size_bytes,
                created_at: row.created_at,
              };
              const { data: blobData, error: dlErr } = await archiveStorage(supabaseAdmin)
                .download(row.storage_path);
              if (dlErr || !blobData) {
                return inspectArchiveBytes(new Uint8Array(0), meta, { sampleLimit: 3 }).then((r) => ({
                  ...r,
                  ok: false,
                  error: dlErr?.message || 'Storage archive object not found',
                }));
              }
              const bytes = new Uint8Array(await blobData.arrayBuffer());
              return inspectArchiveBytes(bytes, meta, { sampleLimit: 3 });
            })
          );
          out.push(...batchResults);
        }
        return out;
      };

      const downloadAndInspectAuditReference = async () => {
        if (!activeAuditReference) return [];
        const meta = {
          id: activeAuditReference.id,
          corpus_seq: null,
          batch_id: activeAuditReference.id,
          original_filename: activeAuditReference.original_filename,
          contributor_name: 'Audit Reference',
          contributor_email: null,
          uploaded_by: null,
          file_size_bytes: activeAuditReference.file_size_bytes,
          created_at: activeAuditReference.created_at,
        };
        const { data: blobData, error: dlErr } = await supabaseAdmin.storage
          .from(AUDIT_REF_BUCKET)
          .download(activeAuditReference.storage_path);
        if (dlErr || !blobData) {
          return [
            await inspectArchiveBytes(new Uint8Array(0), meta, { sampleLimit: 3 }).then((r) => ({
              ...r,
              ok: false,
              error: dlErr?.message || 'Reference archive object not found',
            })),
          ];
        }
        const bytes = new Uint8Array(await blobData.arrayBuffer());
        return [await inspectArchiveBytes(bytes, meta, { sampleLimit: 3 })];
      };

      const [targetInspected, baselineInspected] = await Promise.all([
        downloadAndInspectList(targetRows),
        activeAuditReference
          ? downloadAndInspectAuditReference()
          : downloadAndInspectList(baselineRows),
      ]);

      const report = compareArchiveGroups(targetInspected, baselineInspected, {
        sampleLimit: samples,
      });

      const totalT = typeof targetTotalCount === 'number' ? targetTotalCount : targetRows.length;
      return jsonResponse({
        target_filter: targetParam || targetIdsRaw || targetSeqsRaw || (targetInQualityCheck ? 'queue=quality_check' : ''),
        target_queue: targetInQualityCheck ? 'quality_check' : null,
        baseline_filter: activeAuditReference
          ? `audit_reference:${activeAuditReference.original_filename}`
          : baselineParam || baselineIdsRaw || baselineSeqsRaw || 'earliest_other_contributors',
        baseline_reference: activeAuditReference
          ? {
              id: activeAuditReference.id,
              original_filename: activeAuditReference.original_filename,
              sha256: activeAuditReference.sha256,
              file_size_bytes: activeAuditReference.file_size_bytes,
            }
          : null,
        target_total_count: totalT,
        baseline_total_count:
          activeAuditReference
            ? 1
            : typeof baselineTotalCount === 'number'
              ? baselineTotalCount
              : baselineRows.length,
        offset,
        limit: targetLimit,
        has_more: offset + targetRows.length < totalT,
        next_offset: offset + targetRows.length < totalT ? offset + targetRows.length : null,
        ...report,
      });
    }

    // Resolve single corpus archive (latest or by :seq_or_id / ?seq= / ?batch_id=)
    let targetQuery = supabaseAdmin
      .from('corpus_uploads')
      .select(CORPUS_UPLOAD_SELECT_FIELDS)
      .neq('status', 'failed');

    if (!includeTrashed) {
      targetQuery = targetQuery.eq('is_trashed', false).not('corpus_seq', 'is', null).gte('corpus_seq', 1);
    } else {
      // Rows trashed before serials became permanent have no corpus_seq, so they must not be filtered out by it.
      targetQuery = targetQuery.or('is_trashed.eq.true,corpus_seq.gte.1');
    }

    if (subPath === '/corpora/latest' || (!subPath && actionParam === 'latest')) {
      if (datasetName) {
        targetQuery = targetQuery.eq('dataset_name', datasetName);
      }
      targetQuery = targetQuery
        .order('corpus_seq', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(1);
    } else if (
      subPath.startsWith('/corpora/') ||
      (!subPath &&
        (actionParam === 'get' ||
          actionParam === 'download' ||
          (!actionParam && (url.searchParams.has('seq') || url.searchParams.has('batch_id')))))
    ) {
      const pathTarget = subPath.startsWith('/corpora/')
        ? decodePathPart(subPath.slice('/corpora/'.length))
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
        // Accept either an upload id or a batch_id (identifier is a validated UUID).
        const uuid = identifier.toLowerCase();
        targetQuery = targetQuery.or(`id.eq.${uuid},batch_id.eq.${uuid}`);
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

    const isLatestLookup = subPath === '/corpora/latest' || (!subPath && actionParam === 'latest');
    const archiveQuery = isLatestLookup ? targetQuery : targetQuery.limit(10);
    const { data: archiveRows, error: archiveError } = await retryDbRead(() => archiveQuery);
    if (archiveError) {
      console.error('[corpus-api] Archive query error:', archiveError);
      return jsonResponse({ error: 'Failed to retrieve corpus archive metadata.' }, 500);
    }
    if (Array.isArray(archiveRows) && archiveRows.length > 1) {
      // A batch uploaded twice yields identical files: serve the lowest serial.
      const shas = new Set((archiveRows as CorpusRow[]).map((r) => r.sha256 ?? ''));
      if (shas.size !== 1 || shas.has('')) {
        return jsonResponse(
          {
            error: 'Identifier matches more than one archive; use its upload id or corpus_seq.',
            code: 'ambiguous_batch_id',
            corpus_seqs: (archiveRows as CorpusRow[]).map((r) => r.corpus_seq),
          },
          409
        );
      }
      (archiveRows as CorpusRow[]).sort((a, b) => (a.corpus_seq ?? 0) - (b.corpus_seq ?? 0));
    }
    const archiveData = Array.isArray(archiveRows) ? archiveRows[0] ?? null : null;
    if (!archiveData) {
      return jsonResponse({ error: 'Corpus archive not found' }, 404);
    }

    const archive = archiveData as CorpusRow;
    if (!isSafeStoragePath(archive.storage_path)) {
      return jsonResponse({ error: 'Invalid archive storage reference.' }, 500);
    }
    let resolvedSha256 =
      typeof archive.sha256 === 'string' && archive.sha256.length === 64
        ? archive.sha256
        : null;

    if (!resolvedSha256) {
      const { data: blobData, error: blobError } = await archiveStorage(supabaseAdmin)
        .download(archive.storage_path);
      if (!blobError && blobData) {
        resolvedSha256 = await sha256BytesHex(await blobData.arrayBuffer());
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
      const lowerMsg = errMsg.toLowerCase();
      const isMissingObject =
        errObj?.statusCode === 404 ||
        errObj?.statusCode === '404' ||
        errObj?.statusCode === 400 ||
        errObj?.statusCode === '400' ||
        errObj?.status === 404 ||
        lowerMsg.includes('not found') ||
        lowerMsg.includes('does not exist') ||
        lowerMsg.includes('no such') ||
        lowerMsg.includes('unable to locate');

      if (isMissingObject) {
        return jsonResponse(
          {
            error: 'Storage archive object not found',
            code: 'storage_object_not_found',
            corpus_seq: archive.corpus_seq,
            batch_id: archive.batch_id,
          },
          404
        );
      }
      console.error('[corpus-api] Signed URL error:', errMsg);
      return jsonResponse({ error: 'Failed to generate signed download URL.' }, 500);
    }

    return jsonResponse({
      ...serializeCorpusSummary({ ...archive, sha256: resolvedSha256 }, undefined, null, true),
      expires_in_seconds: expiresIn,
      download_url: signedData.signedUrl,
    });
  } catch (err) {
    console.error('[corpus-api] Unexpected error:', err);
    return jsonResponse({ error: 'Unexpected server error' }, 500);
  }
}));
