import { redactCliSecrets } from './cli_bug_reports.ts';

const VALID_SOURCES = new Set(['web', 'cli', 'server']);
const VALID_STAGES = new Set([
  'prepare',
  'preflight',
  'storage',
  'db_commit',
  'finalize',
  'cli_upload',
]);
const VALID_STATUSES = new Set(['open', 'resolved', 'ignored']);
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SENSITIVE_KEY_REGEX = /(token|secret|password|authorization|cookie|api_?key)/i;

export interface DiagnosticCallerContext {
  userId: string;
  isAdmin: boolean;
}

export interface DiagnosticSampleItem {
  file_name: string;
  file_size_bytes: number | null;
  file_sha256: string | null;
  batch_id: string | null;
  case_id: string | null;
  reason: string;
}

/** Redact tokens, keys, URLs with credentials, and long secrets from diagnostic strings. */
export function redactDiagnosticText(raw: unknown): string {
  return redactCliSecrets(String(raw ?? ''))
    .replace(/https?:\/\/[^/\s:@]+:[^@\s]+@/gi, 'https://[REDACTED]@')
    .replace(/\b(sb_publishable|sb_secret|sbp)_[A-Za-z0-9_-]{8,}\b/g, '$1_[REDACTED]')
    .trim();
}

/** Extract the first R12 case ID mentioned inside an error string, if any. */
export function extractCaseIdFromMessage(message: string): string | null {
  const m = String(message || '').match(/\b(?:Case\s+)?(r[a-f0-9]{4,8}-\d{4})\b/i);
  return m?.[1] ? m[1].toLowerCase() : null;
}

/**
 * Normalize dynamic IDs, numbers, and filenames so repeated identical failures
 * across 20–200 files collapse cleanly into one deduplicated diagnostic fingerprint.
 */
export function normalizeDiagnosticErrorForFingerprint(raw: unknown): string {
  return redactDiagnosticText(raw)
    .split('|')[0]
    .toLowerCase()
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, '<uuid>')
    .replace(/\b[0-9a-f]{16,64}\b/g, '<hex>')
    .replace(/\bcase\s+[a-z0-9._-]+-\d{4}(?:\/[a-z0-9._-]+)?\b/gi, 'case <case_id>')
    .replace(/\br[a-f0-9]{4,8}-\d{4}\b/gi, '<case_id>')
    .replace(/\b\d+(?:\.\d+)?x\b/g, '<N>x')
    .replace(/\b\d+\s*\/\s*\d+\b/g, '<n>/<total>')
    .replace(/\bmin\s+\d+\b/g, 'min <n>')
    .replace(/#\d{3,8}\b/g, '#<seq>')
    .replace(/"[^"\n]{1,64}"/g, '"<val>"')
    .replace(/\(\d+\s*\/\s*\d+\)/g, '(<n>/<total>)')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
}

/** Deterministic SHA-256 fingerprint (first 32 hex chars) for grouping recurring errors. */
export async function computeDiagnosticFingerprint(input: {
  stage: string;
  errorCode?: string | null;
  errorMessage: string;
}): Promise<string> {
  const canonical = [
    String(input.stage || '').trim().toLowerCase(),
    String(input.errorCode || '').trim().toLowerCase(),
    normalizeDiagnosticErrorForFingerprint(input.errorMessage),
  ].join('|');

  if (globalThis.crypto?.subtle) {
    const bytes = new TextEncoder().encode(canonical);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32);
  }

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const c = canonical.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function sanitizeDiagnosticSamples(rawSamples: unknown): DiagnosticSampleItem[] {
  if (!Array.isArray(rawSamples)) return [];
  const out: DiagnosticSampleItem[] = [];
  for (const item of rawSamples.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const fileName = redactDiagnosticText(rec.file_name ?? rec.fileName ?? 'corpus.zip').slice(0, 180) || 'corpus.zip';
    const rawSize = Number(rec.file_size_bytes ?? rec.fileSizeBytes);
    const fileSize = Number.isFinite(rawSize) && rawSize >= 0 ? Math.floor(rawSize) : null;
    const shaRaw = redactDiagnosticText(rec.file_sha256 ?? rec.sha256 ?? '').slice(0, 64);
    const batchRaw = redactDiagnosticText(rec.batch_id ?? rec.batchId ?? '').slice(0, 96);
    const reason = redactDiagnosticText(rec.reason ?? rec.error_message ?? '').slice(0, 500);
    const caseRaw =
      redactDiagnosticText(rec.case_id ?? rec.caseId ?? '').slice(0, 64) ||
      extractCaseIdFromMessage(reason) ||
      '';
    out.push({
      file_name: fileName,
      file_size_bytes: fileSize,
      file_sha256: shaRaw || null,
      batch_id: batchRaw || null,
      case_id: caseRaw || null,
      reason,
    });
  }
  return out;
}

export function sanitizeDiagnosticMetadata(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const input = raw as Record<string, unknown>;
  const cleaned: Record<string, unknown> = {};
  const entries = Object.entries(input).slice(0, 24);
  for (const [k, v] of entries) {
    const key = String(k || '').slice(0, 64);
    if (!key || SENSITIVE_KEY_REGEX.test(key)) continue;
    if (v === null || typeof v === 'number' || typeof v === 'boolean') {
      cleaned[key] = v;
    } else if (typeof v === 'string') {
      cleaned[key] = redactDiagnosticText(v).slice(0, 600);
    } else if (Array.isArray(v)) {
      cleaned[key] = v
        .slice(0, 12)
        .map((el) =>
          typeof el === 'string'
            ? redactDiagnosticText(el).slice(0, 240)
            : typeof el === 'number' || typeof el === 'boolean' || el === null
              ? el
              : redactDiagnosticText(JSON.stringify(el)).slice(0, 240)
        );
    } else if (typeof v === 'object') {
      cleaned[key] = sanitizeDiagnosticMetadata(v);
    }
  }
  return cleaned;
}

function normalizeSource(raw: unknown): 'web' | 'cli' | 'server' {
  const s = String(raw || '').trim().toLowerCase();
  return VALID_SOURCES.has(s) ? (s as 'web' | 'cli' | 'server') : 'web';
}

function normalizeStage(raw: unknown): string {
  const s = String(raw || '').trim().toLowerCase();
  return VALID_STAGES.has(s) ? s : 'finalize';
}

/**
 * Record (or deduplicate-increment) a contributor upload failure diagnostic row.
 * All incoming payloads are redacted before persistence.
 */
export async function submitUploadDiagnostic(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  caller: DiagnosticCallerContext,
  body: Record<string, unknown>
): Promise<{ httpStatus: number; body: Record<string, unknown> }> {
  const source = normalizeSource(body.source);
  const stage = normalizeStage(body.stage);
  const errorCode = redactDiagnosticText(body.error_code ?? body.code ?? '').slice(0, 80) || null;
  const errorMessage = redactDiagnosticText(body.error_message ?? body.reason ?? body.error ?? '').slice(0, 4000);
  if (!errorMessage) {
    return {
      httpStatus: 400,
      body: { error: 'error_message is required to record an upload diagnostic.' },
    };
  }

  const samples = sanitizeDiagnosticSamples(body.sample_items ?? body.samples);
  const fileName =
    redactDiagnosticText(body.file_name ?? body.original_filename ?? samples[0]?.file_name ?? 'corpus.zip').slice(0, 260) ||
    'corpus.zip';
  const rawFileSize = Number(body.file_size_bytes ?? body.fileSizeBytes ?? samples[0]?.file_size_bytes);
  const fileSizeBytes = Number.isFinite(rawFileSize) && rawFileSize >= 0 ? Math.floor(rawFileSize) : null;
  const fileSha256 =
    redactDiagnosticText(body.file_sha256 ?? body.sha256 ?? samples[0]?.file_sha256 ?? '').slice(0, 128) || null;
  const batchId =
    redactDiagnosticText(body.batch_id ?? body.batchId ?? samples[0]?.batch_id ?? '').slice(0, 128) || null;
  const caseId =
    redactDiagnosticText(
      body.case_id ?? body.caseId ?? samples[0]?.case_id ?? extractCaseIdFromMessage(errorMessage) ?? ''
    ).slice(0, 128) || null;
  const rawFailedCount = Number(body.failed_count ?? body.failedCount);
  const failedCount = Number.isFinite(rawFailedCount) && rawFailedCount >= 1
    ? Math.min(Math.floor(rawFailedCount), 10000)
    : Math.max(samples.length, 1);

  const fingerprint = await computeDiagnosticFingerprint({
    stage,
    errorCode,
    errorMessage,
  });

  const metadata = sanitizeDiagnosticMetadata(body.diagnostics ?? body.metadata);

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('full_name, email')
    .eq('id', caller.userId)
    .maybeSingle();

  const contributorName =
    typeof profile?.full_name === 'string' && profile.full_name.trim()
      ? profile.full_name.trim().slice(0, 160)
      : 'Member';
  const contributorEmail =
    typeof profile?.email === 'string' && profile.email.trim()
      ? profile.email.trim().slice(0, 256)
      : null;

  const { data: recorded, error } = await supabaseAdmin.rpc('upsert_upload_diagnostic', {
    p_fingerprint: fingerprint,
    p_user_id: caller.userId,
    p_contributor_name: contributorName,
    p_contributor_email: contributorEmail,
    p_source: source,
    p_stage: stage,
    p_error_code: errorCode,
    p_file_name: fileName,
    p_file_size_bytes: fileSizeBytes,
    p_file_sha256: fileSha256,
    p_batch_id: batchId,
    p_case_id: caseId,
    p_error_message: errorMessage,
    p_failed_count: failedCount,
    p_sample_items: samples,
    p_diagnostics: metadata,
  });

  if (error || !recorded) {
    return {
      httpStatus: 500,
      body: { error: error?.message || 'Failed to record upload diagnostic.' },
    };
  }

  return {
    httpStatus: 201,
    body: {
      ok: true,
      diagnostic: recorded,
    },
  };
}

// Callers (one object per request) whose failure is already recorded, so the
// router's catch-all in upload_failure_net.ts does not record it twice.
const recordedCallers = new WeakSet<object>();

/** True when this request already recorded an upload diagnostic. */
export function wasUploadFailureRecorded(caller: object): boolean {
  return recordedCallers.has(caller);
}

/** Non-blocking server-side helper to capture Edge Function upload rejections. */
export async function captureServerUploadFailure(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  caller: DiagnosticCallerContext,
  params: {
    source?: 'web' | 'cli' | 'server';
    stage: 'preflight' | 'storage' | 'db_commit' | 'finalize' | 'cli_upload';
    errorCode?: string | null;
    fileName?: string | null;
    fileSizeBytes?: number | null;
    fileSha256?: string | null;
    batchId?: string | null;
    errorMessage: string;
    diagnostics?: Record<string, unknown>;
  }
): Promise<void> {
  recordedCallers.add(caller);
  try {
    await submitUploadDiagnostic(supabaseAdmin, caller, {
      source: params.source ?? 'server',
      stage: params.stage,
      error_code: params.errorCode ?? null,
      file_name: params.fileName ?? 'corpus.zip',
      file_size_bytes: params.fileSizeBytes ?? null,
      file_sha256: params.fileSha256 ?? null,
      batch_id: params.batchId ?? null,
      error_message: params.errorMessage,
      failed_count: 1,
      diagnostics: params.diagnostics ?? {},
    });
  } catch (err) {
    console.warn('[upload-diagnostics] Failed recording server failure:', err);
  }
}

/** List upload failure diagnostics (Admins see all; contributors see only their own). */
export async function listUploadDiagnostics(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  caller: DiagnosticCallerContext,
  options: { status?: string | null; stage?: string | null; source?: string | null; limit?: number }
): Promise<{ httpStatus: number; body: Record<string, unknown> }> {
  const boundedLimit = Math.min(Math.max(Math.floor(Number(options.limit) || 30), 1), 100);
  const statusFilter = String(options.status || '').trim().toLowerCase();
  const stageFilter = String(options.stage || '').trim().toLowerCase();
  const sourceFilter = String(options.source || '').trim().toLowerCase();

  let query = supabaseAdmin
    .from('upload_diagnostics')
    .select(
      'id, fingerprint, user_id, contributor_name, contributor_email, source, stage, error_code, file_name, file_size_bytes, file_sha256, batch_id, case_id, error_message, failed_count, occurrence_count, sample_items, diagnostics, status, resolution_note, resolved_by, resolved_at, first_seen_at, last_seen_at, created_at, updated_at'
    )
    .order('last_seen_at', { ascending: false })
    .limit(boundedLimit);

  if (!caller.isAdmin) {
    query = query.eq('user_id', caller.userId);
  }
  if (statusFilter && statusFilter !== 'all' && VALID_STATUSES.has(statusFilter)) {
    query = query.eq('status', statusFilter);
  }
  if (stageFilter && stageFilter !== 'all' && VALID_STAGES.has(stageFilter)) {
    query = query.eq('stage', stageFilter);
  }
  if (sourceFilter && sourceFilter !== 'all' && VALID_SOURCES.has(sourceFilter)) {
    query = query.eq('source', sourceFilter);
  }

  let openCountQuery = supabaseAdmin
    .from('upload_diagnostics')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'open');
  if (!caller.isAdmin) {
    openCountQuery = openCountQuery.eq('user_id', caller.userId);
  }

  const [{ data, error }, { count: openCount }] = await Promise.all([query, openCountQuery]);
  if (error) {
    return {
      httpStatus: 500,
      body: { error: error.message },
    };
  }

  return {
    httpStatus: 200,
    body: {
      ok: true,
      diagnostics: data ?? [],
      open_count: typeof openCount === 'number' ? openCount : 0,
    },
  };
}

/** Admin-only triage update (`open` | `resolved` | `ignored`) with optional resolution note. */
export async function updateUploadDiagnosticStatus(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  caller: DiagnosticCallerContext,
  body: Record<string, unknown>
): Promise<{ httpStatus: number; body: Record<string, unknown> }> {
  if (!caller.isAdmin) {
    return {
      httpStatus: 403,
      body: { error: 'Forbidden: only admins can update upload diagnostics status.' },
    };
  }

  const id = String(body.id || '').trim();
  if (!UUID_REGEX.test(id)) {
    return {
      httpStatus: 400,
      body: { error: 'Valid diagnostic UUID id is required.' },
    };
  }

  const nextStatus = String(body.status || 'resolved').trim().toLowerCase();
  if (!VALID_STATUSES.has(nextStatus)) {
    return {
      httpStatus: 400,
      body: { error: 'Invalid status. Expected open, resolved, or ignored.' },
    };
  }

  const resolutionNote = redactDiagnosticText(body.resolution_note ?? body.note ?? '').slice(0, 1000);
  const updatePayload: Record<string, unknown> = {
    status: nextStatus,
    resolved_by: nextStatus === 'open' ? null : caller.userId,
    resolved_at: nextStatus === 'open' ? null : new Date().toISOString(),
  };
  if (body.resolution_note !== undefined || body.note !== undefined) {
    updatePayload.resolution_note = resolutionNote || null;
  }

  const { data: updated, error } = await supabaseAdmin
    .from('upload_diagnostics')
    .update(updatePayload)
    .eq('id', id)
    .select(
      'id, fingerprint, user_id, contributor_name, contributor_email, source, stage, error_code, file_name, file_size_bytes, file_sha256, batch_id, case_id, error_message, failed_count, occurrence_count, sample_items, diagnostics, status, resolution_note, resolved_by, resolved_at, first_seen_at, last_seen_at, created_at, updated_at'
    )
    .maybeSingle();

  if (error) {
    return {
      httpStatus: 500,
      body: { error: error.message },
    };
  }
  if (!updated) {
    return {
      httpStatus: 404,
      body: { error: 'Upload diagnostic record not found.' },
    };
  }

  return {
    httpStatus: 200,
    body: {
      ok: true,
      diagnostic: updated,
    },
  };
}
