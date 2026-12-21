// Catch-all for upload failures (R12 ZIP via API key or website, the signed
// two-step CLI upload, coding-task packages). Any error response that no
// route recorded itself goes to upload_diagnostics here, so admins see every
// failed upload, whatever the cause: bad ZIP, size limit, duplicate, rate
// limit, forbidden key scope, storage or database failure.

import { captureServerUploadFailure, wasUploadFailureRecorded } from './upload_diagnostics.ts';

type Stage = 'preflight' | 'storage' | 'db_commit' | 'finalize' | 'cli_upload';

const UPLOAD_ACTION_STAGES: Record<string, Stage> = {
  '': 'preflight',
  cli_prepare_signed_upload: 'preflight',
  cli_commit_signed_upload: 'db_commit',
  task_upload: 'preflight',
};

export interface UploadFailureCaller {
  userId: string;
  isAdmin: boolean;
  authMethod: string;
}

/** True for the POST actions that upload an archive or package. */
export function isUploadRequest(method: string, action: string): boolean {
  return method === 'POST' && Object.prototype.hasOwnProperty.call(UPLOAD_ACTION_STAGES, action);
}

/** Content (the rules refused this file, auto-resolved after a later success) or system (needs an admin). */
export function failureKind(status: number): 'content' | 'system' {
  return status >= 500 || status === 401 || status === 403 ? 'system' : 'content';
}

/** Pulls a readable error out of a JSON error body. */
export function describeFailureBody(status: number, body: unknown): { code: string; message: string } {
  const rec = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const code = typeof rec.code === 'string' && rec.code.trim() ? rec.code.trim() : `http_${status}`;
  const parts = [rec.error, rec.message, rec.reason, rec.hint]
    .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    .map((v) => v.trim());
  const defects = Array.isArray(rec.defects) ? rec.defects.slice(0, 5).map((d) => String(d)) : [];
  let message = [...new Set(parts)].join(' | ');
  if (defects.length) message = [message, ...defects].filter(Boolean).join(' | ');
  if (!message) message = Object.keys(rec).length ? JSON.stringify(rec).slice(0, 1500) : `Upload failed with HTTP ${status}.`;
  return { code, message };
}

/** Codes of a 503 that asks the client to wait and retry (upload_capacity.ts, commit slots). */
export const BACKPRESSURE_CODES = new Set(['storage_busy', 'queue_full', 'commit_busy']);

export function isBackpressure(status: number, body: unknown): boolean {
  const code = body && typeof body === 'object' ? (body as Record<string, unknown>).code : null;
  if (status === 429 && code === 'rate_limited') return true;
  return status === 503 && typeof code === 'string' && BACKPRESSURE_CODES.has(code);
}

/** Header that tells the CLI the server recorded this failure, so it does not report it again. */
export const RECORDED_HEADER = 'x-craftly-diagnostic';

function markRecorded(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set(RECORDED_HEADER, 'recorded');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** Records the failure behind an error response unless a route already did, and marks the response. */
export async function recordUnreportedUploadFailure(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  caller: UploadFailureCaller,
  req: Request,
  action: string,
  response: Response
): Promise<Response> {
  if (response.status < 400 || !isUploadRequest(req.method, action)) return response;
  if (wasUploadFailureRecorded(caller)) return markRecorded(response);
  const body = await response.clone().json().catch(() => null);
  // Backpressure (server busy, retry later) is not a failure: the client waits and
  // retries, and reports only if every retry fails. Recording each refusal would add
  // a database write per request at exactly the moment the database is busiest.
  if (isBackpressure(response.status, body)) return response;
  const { code, message } = describeFailureBody(response.status, body);
  const size = Number(req.headers.get('content-length'));
  await captureServerUploadFailure(supabaseAdmin, caller, {
    source: caller.authMethod === 'cli_key' ? 'cli' : 'server',
    stage: UPLOAD_ACTION_STAGES[action],
    errorCode: code,
    fileName: req.headers.get('x-original-filename') || (action === 'task_upload' ? 'task.zip' : 'corpus.zip'),
    fileSizeBytes: action === '' || action === 'task_upload' ? (Number.isFinite(size) && size > 0 ? size : null) : null,
    errorMessage: message,
    diagnostics: {
      kind: failureKind(response.status),
      action: action || 'direct_upload',
      http_status: response.status,
      auth_method: caller.authMethod,
    },
  });
  return markRecorded(response);
}

/** A revoked or expired CLI key on an upload: recorded under the key's owner so admins can help. */
export async function recordRejectedUploadKey(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  ownerId: string,
  req: Request,
  action: string,
  reason: string
): Promise<void> {
  if (!isUploadRequest(req.method, action)) return;
  await captureServerUploadFailure(supabaseAdmin, { userId: ownerId, isAdmin: false }, {
    source: 'cli',
    stage: 'preflight',
    errorCode: 'cli_key_rejected',
    fileName: req.headers.get('x-original-filename') || 'corpus.zip',
    errorMessage: reason,
    diagnostics: { kind: 'system', action: action || 'direct_upload', http_status: 401 },
  });
}
