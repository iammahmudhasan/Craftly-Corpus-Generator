export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-original-filename, x-dataset-name, x-model-version, x-allow-match-ids, x-quality-notes',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
};

export const AUDIT_REF_BUCKET = 'corpus-audit-references';

export const MAX_AUDIT_REF_BYTES = 33554432;

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

export function formatSerialFilename(seq: number | null | undefined): string | null {
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq <= 0) return null;
  return `corpus_${String(seq).padStart(6, '0')}.zip`;
}

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A batch_id is a label its author typed; two batches may share one (docs/decisions/0060). The case
 * index needs a unique key, so the second gets the start of its file hash behind it.
 */
export const ownBatchKey = (batchId: string, sourceSha: string): string => `${batchId.slice(0, 118)}-${sourceSha.slice(0, 8)}`;

export const SAFE_BATCH_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

/** SQLSTATEs where the rolled-back commit may succeed if tried again. */
const TRANSIENT_DB_CODES = new Set(['57014', '40001', '40P01', '55P03', '53300']);

/**
 * A commit RPC error is definite when Postgres or PostgREST returned an error code:
 * the transaction was rolled back, so nothing was stored. Only an error without a
 * code (network failure, lost response) leaves the outcome unknown.
 */
export function classifyCommitError(err: { code?: string | null; message?: string | null } | null | undefined): {
  definite: boolean;
  retryable: boolean;
} {
  const code = typeof err?.code === 'string' ? err.code : '';
  const definite = /^[0-9A-Z]{5}$/.test(code) || code.startsWith('PGRST');
  return { definite, retryable: !definite || TRANSIENT_DB_CODES.has(code) };
}

/**
 * Runs a commit RPC and, when it fails with a rolled-back transient error (statement timeout,
 * lock or serialization conflict), runs it once more after a short pause. Nothing was stored
 * by the failed attempt, so the retry is safe; a brief database spike no longer reaches the user.
 */
export async function rpcWithBusyRetry<R>(call: () => Promise<R>, waitMs = 1500): Promise<R> {
  const first = await call();
  const error = (first as { error?: { code?: string | null; message?: string | null } | null }).error;
  if (!error) return first;
  const kind = classifyCommitError(error);
  if (!kind.definite || !kind.retryable) return first;
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  return await call();
}

/** The JSON object of a request, or the answer that says why it is none. */
export async function readJson(req: Request, maxBytes: number): Promise<Record<string, unknown> | Response> {
  const text = await req.text();
  if (text.length > maxBytes) return jsonResponse({ code: 'body_too_large', max_bytes: maxBytes }, 413);
  try {
    const v = text.trim() ? JSON.parse(text) : {};
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // fall through
  }
  return jsonResponse({ code: 'invalid_json' }, 400);
}
