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

export const SAFE_BATCH_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
