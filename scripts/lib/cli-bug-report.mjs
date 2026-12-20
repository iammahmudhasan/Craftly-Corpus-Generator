import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deriveUploadEndpointUrl } from './cli-upload.mjs';

export const LAST_CLI_ERROR_PATH = path.join(os.tmpdir(), 'craftly-corpus-last-error.json');

/** Redact CLI API keys, bearer tokens, JWTs, and sensitive env values from diagnostics. */
export function redactSensitiveCliText(raw) {
  return String(raw || '')
    .replace(/\bcfk_live_[A-Za-z0-9_-]{8,}\b/g, 'cfk_live_[REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g, '[JWT_REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._-]{12,}/gi, 'Bearer [REDACTED]')
    .replace(
      /(CRAFTLY_CLI_KEY|SUPABASE_SERVICE_ROLE_KEY|CLI_KEY_ENCRYPTION_SECRET)\s*=\s*\S+/gi,
      '$1=[REDACTED]'
    );
}

/** Sanitize CLI args so flags containing keys or tokens are never written to bug diagnostics. */
export function sanitizeCliArgs(args) {
  const list = Array.isArray(args) ? args : [];
  const masked = [];
  let redactNext = false;
  for (const item of list) {
    const str = String(item);
    if (redactNext) {
      masked.push('[REDACTED]');
      redactNext = false;
      continue;
    }
    if (/^--(api-key|key|token)$/i.test(str)) {
      masked.push(str);
      redactNext = true;
      continue;
    }
    if (/^--(api-key|key|token)=/i.test(str)) {
      const [flag] = str.split('=', 1);
      masked.push(`${flag}=[REDACTED]`);
      continue;
    }
    masked.push(redactSensitiveCliText(str));
  }
  return masked.join(' ');
}

/** Persist the latest CLI error in os.tmpdir() so `--attach-last-error` can include it cleanly. */
export function recordLastCliError(args, err, targetPath = LAST_CLI_ERROR_PATH) {
  try {
    const message = redactSensitiveCliText(err instanceof Error ? err.message : String(err || ''));
    const rawStack = err instanceof Error && err.stack ? err.stack : '';
    const stackLines = redactSensitiveCliText(rawStack)
      .split(/\r?\n/)
      .slice(0, 8)
      .join('\n');
    const payload = {
      captured_at: new Date().toISOString(),
      command: `craftly-corpus ${sanitizeCliArgs(args)}`.trim(),
      error_message: message.slice(0, 1200),
      stack: stackLines.slice(0, 1500),
      node_version: process.version,
      platform: `${process.platform}-${process.arch}`,
    };
    fs.writeFileSync(targetPath, JSON.stringify(payload, null, 2), 'utf8');
    return payload;
  } catch {
    return null;
  }
}

export function readLastCliError(targetPath = LAST_CLI_ERROR_PATH) {
  try {
    if (!fs.existsSync(targetPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function resolveEndpointHost(apiUrl) {
  try {
    return new URL(String(apiUrl || '')).host;
  } catch {
    return '';
  }
}

async function parseJsonResponse(res, fallbackMsg) {
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.error || `${fallbackMsg} (HTTP ${res.status})`);
  }
  return payload;
}

/** Submit a bug report to `/functions/v1/corpus-upload?action=cli_bug_report`. */
export async function submitCliBugReport({
  apiUrl,
  apiKey,
  title,
  description,
  priority,
  command,
  errorText,
  attachLastError = false,
  lastErrorPath = LAST_CLI_ERROR_PATH,
  fetchImpl = fetch,
}) {
  const uploadUrl = deriveUploadEndpointUrl(apiUrl);
  const lastErr = attachLastError ? readLastCliError(lastErrorPath) : null;
  if (attachLastError && !lastErr && !errorText && !title) {
    throw new Error(`No saved CLI error found at ${lastErrorPath}. Pass --title "..." and --description "...".`);
  }

  const effectiveCommand = command || lastErr?.command || '';
  const effectiveError = errorText || lastErr?.error_message || '';
  const effectiveTitle =
    String(title || '').trim() ||
    (effectiveError ? `CLI error: ${effectiveError.slice(0, 110)}` : '');

  if (effectiveTitle.length < 3) {
    throw new Error('Bug report requires --title "<short summary>" (at least 3 chars).');
  }

  const res = await fetchImpl(`${uploadUrl}?action=cli_bug_report`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title: redactSensitiveCliText(effectiveTitle),
      description: redactSensitiveCliText(description || ''),
      priority: priority || undefined,
      diagnostics: {
        command: effectiveCommand,
        error_message: effectiveError,
        stack: lastErr?.stack || '',
        node_version: lastErr?.node_version || process.version,
        platform: lastErr?.platform || `${process.platform}-${process.arch}`,
        cli_version: 'craftly-corpus-cli',
        endpoint_host: resolveEndpointHost(uploadUrl),
        captured_at: lastErr?.captured_at || new Date().toISOString(),
      },
    }),
  });

  const payload = await parseJsonResponse(res, 'Failed to submit CLI bug report');
  return {
    ...payload,
    attached_last_error: Boolean(lastErr),
    workspace_hint: 'Saved to Workspace -> Feedback -> Bug Reports.',
  };
}

/** List CLI bug reports from `/functions/v1/corpus-upload?action=cli_bug_reports`. */
export async function listCliBugReports({
  apiUrl,
  apiKey,
  status = 'all',
  limit = 25,
  includeAll = false,
  fetchImpl = fetch,
}) {
  const uploadUrl = deriveUploadEndpointUrl(apiUrl);
  const q = new URLSearchParams({ action: 'cli_bug_reports', limit: String(limit) });
  if (status && status !== 'all') q.set('status', status);
  if (includeAll) q.set('all', '1');

  const res = await fetchImpl(`${uploadUrl}?${q.toString()}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
  });
  return parseJsonResponse(res, 'Failed to list CLI bug reports');
}

/** The caller's own bug reports with status and admin note (`action=cli_bug_reports_mine`; upload-only keys too). */
export async function listMyCliBugReports({ apiUrl, apiKey, limit = 25, fetchImpl = fetch }) {
  const uploadUrl = deriveUploadEndpointUrl(apiUrl);
  const res = await fetchImpl(`${uploadUrl}?action=cli_bug_reports_mine`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ limit }),
  });
  return parseJsonResponse(res, 'Failed to list your bug reports');
}

/** Admin update/resolve of a CLI bug report via `/functions/v1/corpus-upload?action=cli_bug_report_update`. */
export async function updateCliBugReport({
  apiUrl,
  apiKey,
  id,
  status = 'resolved',
  notes = '',
  fetchImpl = fetch,
}) {
  const uploadUrl = deriveUploadEndpointUrl(apiUrl);
  const res = await fetchImpl(`${uploadUrl}?action=cli_bug_report_update`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      id,
      status,
      admin_note: redactSensitiveCliText(notes),
    }),
  });
  return parseJsonResponse(res, 'Failed to update CLI bug report');
}

/** Fire-and-forget automatic diagnostic capture when a CLI corpus upload fails. */
export async function reportCliUploadFailure({
  apiUrl,
  apiKey,
  fileName,
  fileSizeBytes = null,
  fileSha256 = null,
  batchId = null,
  stage = 'cli_upload',
  errorCode = 'cli_upload_failed',
  errorMessage,
  kind = 'system',
  fetchImpl = fetch,
}) {
  if (!apiUrl || !apiKey || !errorMessage) return null;
  try {
    const uploadUrl = deriveUploadEndpointUrl(apiUrl);
    const res = await fetchImpl(`${uploadUrl}?action=upload_diagnostics_report`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        source: 'cli',
        stage,
        error_code: errorCode,
        file_name: fileName || 'corpus.zip',
        file_size_bytes: fileSizeBytes,
        file_sha256: fileSha256,
        batch_id: batchId,
        error_message: redactSensitiveCliText(errorMessage).slice(0, 4000),
        failed_count: 1,
        diagnostics: {
          kind: kind === 'content' ? 'content' : 'system',
          node_version: process.version,
          platform: `${process.platform}-${process.arch}`,
          cli_version: 'craftly-corpus-cli',
        },
      }),
    });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  }
}

/** List captured upload failure diagnostics from `/functions/v1/corpus-upload?action=upload_diagnostics`. */
export async function listCliUploadDiagnostics({
  apiUrl,
  apiKey,
  status = 'open',
  stage = 'all',
  source = 'all',
  limit = 30,
  fetchImpl = fetch,
}) {
  const uploadUrl = deriveUploadEndpointUrl(apiUrl);
  const q = new URLSearchParams({
    action: 'upload_diagnostics',
    status: status || 'open',
    limit: String(limit),
  });
  if (stage && stage !== 'all') q.set('stage', stage);
  if (source && source !== 'all') q.set('source', source);

  const res = await fetchImpl(`${uploadUrl}?${q.toString()}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
  });
  return parseJsonResponse(res, 'Failed to list upload failure diagnostics');
}

/** Admin update/resolve for an upload failure diagnostic row. */
export async function updateCliUploadDiagnostic({
  apiUrl,
  apiKey,
  id,
  status = 'resolved',
  notes = '',
  fetchImpl = fetch,
}) {
  const uploadUrl = deriveUploadEndpointUrl(apiUrl);
  const res = await fetchImpl(`${uploadUrl}?action=upload_diagnostics_update`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      id,
      status,
      resolution_note: redactSensitiveCliText(notes),
    }),
  });
  return parseJsonResponse(res, 'Failed to update upload diagnostic');
}
