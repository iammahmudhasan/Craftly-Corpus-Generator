// craftly-task/1 coding-task packages (ADR 0014), phase 1.
//
//   POST ?action=task_upload         anyone signed in or with a CLI key; body = package ZIP. Checks transport limits only,
//                                    stores it in R2 under tasks/<task_id>/<sha256>.zip, queues it.
//   GET  ?action=task_mine           website session; the caller's own tasks and their checks.
//   GET  ?action=task_status         admin; counts by status and tier, recent rejections.
//   POST ?action=task_queue_claim    task runner (GitHub OIDC) or admin; leases pending packages
//                                    and returns short-lived R2 download links.
//   POST ?action=task_queue_report   task runner or admin; records one validation report.
//   POST ?action=task_delete         admin; {task_id}: removes the row, its reports and its bundles.
//   POST ?action=task_custody_sweep  task runner or admin; splits accepted packages, see coding_task_custody.ts.
//   task_admin_list, task_package, task_review: admin review, see coding_task_review_routes.ts.
//
// Every format rule lives in static-suite/task_package.py and runs in the task runner.
// tasks/ keys never match archive_links' path rule, so packages cannot be opened through
// download links; once accepted, hidden tests and the fix move to tasks-private/, which
// r2SignedUrl refuses to sign at all.

import { sha256Hex } from '../_shared/r2_sigv4.ts';
import { r2Delete, r2PutVerified, r2SignedUrl } from '../_shared/r2_store.ts';
import { type RunnerClaims } from './github_oidc.ts';
import { readZipMembers } from './static_worker.ts';
import { jsonResponse } from './upload_http.ts';
import { TASK_REVIEW_ACTIONS, handleTaskReviewRoute } from './coding_task_review_routes.ts';
import { sweepCustody } from './coding_task_custody.ts';

export const TASK_FORMAT = 'craftly-task/1';
export const MAX_TASK_PACKAGE_BYTES = 5 * 1024 * 1024;
export const MAX_REPORT_BYTES = 60 * 1024;
export const TASK_LINK_SECONDS = 900;
const TASK_ID_RE = /^ct-[a-z0-9][a-z0-9-]{2,78}$/;
const SHA_RE = /^[0-9a-f]{64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const TASK_ACTIONS = [
  'task_upload', 'task_mine', 'task_status', 'task_delete', 'task_queue_claim', 'task_queue_report',
  'task_admin_list', 'task_package', 'task_review', 'task_custody_sweep',
];
export const TASK_DAILY_LIMIT = 300;
export const TASK_RUNNER_ACTIONS = ['task_queue_claim', 'task_queue_report', 'task_custody_sweep'];

export type TaskRunner = { via: 'github_oidc'; claims: RunnerClaims } | { via: 'admin'; userId: string };

export interface TaskHeader {
  task_id: string;
  kind: string | null;
  runtime_python: string | null;
  statement_language: string | null;
  origin: string | null;
  source_ref: string | null;
}

const short = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 ? v.slice(0, max) : null);

/** Read just enough of a package to file it: task.json's format and ids. */
export async function readTaskHeader(bytes: Uint8Array): Promise<TaskHeader | { error: string }> {
  let members: Map<string, Uint8Array>;
  try {
    ({ members } = await readZipMembers(bytes, MAX_TASK_PACKAGE_BYTES, { requireV21Roots: false }));
  } catch (err) {
    return { error: `not a readable package ZIP: ${err instanceof Error ? err.message : String(err)}` };
  }
  const raw = members.get('task.json');
  if (!raw) return { error: 'task.json is missing' };
  let spec: Record<string, unknown>;
  try {
    spec = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch {
    return { error: 'task.json is not valid UTF-8 JSON' };
  }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return { error: 'task.json must be an object' };
  if (spec.format !== TASK_FORMAT) return { error: `format must be ${TASK_FORMAT}` };
  if (typeof spec.task_id !== 'string' || !TASK_ID_RE.test(spec.task_id)) return { error: 'task_id must match ct-<lowercase-id>' };
  if (!members.has('solution/patch.diff')) return { error: 'solution/patch.diff is missing' };
  const runtime = (spec.runtime ?? {}) as Record<string, unknown>;
  const prov = (spec.provenance ?? {}) as Record<string, unknown>;
  return {
    task_id: spec.task_id,
    kind: short(spec.kind, 32),
    runtime_python: short(runtime.python, 8),
    statement_language: short(spec.statement_language, 8),
    origin: short(prov.origin, 32),
    source_ref: short(prov.source_ref, 300),
  };
}

// deno-lint-ignore no-explicit-any
export async function handleTaskUpload(req: Request, supabaseAdmin: any, userId: string, isAdmin = true): Promise<Response> {
  const declared = Number(req.headers.get('content-length') || '0');
  if (declared > MAX_TASK_PACKAGE_BYTES) return jsonResponse({ code: 'package_too_large', max_bytes: MAX_TASK_PACKAGE_BYTES }, 413);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_TASK_PACKAGE_BYTES) {
    return jsonResponse({ code: 'package_too_large', max_bytes: MAX_TASK_PACKAGE_BYTES }, 413);
  }
  const header = await readTaskHeader(bytes);
  if ('error' in header) return jsonResponse({ code: 'invalid_package', error: header.error }, 422);

  // A task id belongs to whoever first uploaded it; only they (or an admin) may replace it.
  if (!isAdmin) {
    const { data: existing } = await supabaseAdmin.from('coding_tasks').select('uploaded_by').eq('task_id', header.task_id).maybeSingle();
    if (existing && existing.uploaded_by !== userId) {
      return jsonResponse({ code: 'task_id_taken', task_id: header.task_id, error: 'Choose another task_id (use your own prefix).' }, 409);
    }
  }
  const sha = await sha256Hex(bytes);
  const key = `tasks/${header.task_id}/${sha}.zip`;
  const put = await r2PutVerified(key, bytes);
  if (!put.ok) return jsonResponse({ code: 'storage_failed', error: put.error }, 502);

  const { data, error } = await supabaseAdmin.rpc('register_coding_task', {
    p_task_id: header.task_id,
    p_package_key: key,
    p_sha256: sha,
    p_bytes: bytes.byteLength,
    p_kind: header.kind,
    p_runtime_python: header.runtime_python,
    p_statement_language: header.statement_language,
    p_origin: header.origin,
    p_source_ref: header.source_ref,
    p_uploaded_by: userId,
  });
  if (error) {
    await r2Delete(key);
    return jsonResponse({ code: 'register_failed', error: error.message }, 500);
  }
  if (!data?.ok) {
    if (data?.code !== 'exists') await r2Delete(key);
    // Contributors never learn another uploader's task id or status.
    return jsonResponse(
      isAdmin ? { code: data?.code ?? 'register_failed', task_id: data?.task_id, status: data?.status } : { code: data?.code ?? 'register_failed', task_id: header.task_id },
      409
    );
  }
  if (data.code === 'replaced' && typeof data.previous_package_key === 'string' && data.previous_package_key !== key) {
    await r2Delete(data.previous_package_key);
  }
  if (data.code === 'replaced' && typeof data.previous_grader_key === 'string') await r2Delete(data.previous_grader_key);
  return jsonResponse({ code: data.code, task_id: header.task_id, status: data.status, package_sha256: sha }, data.code === 'created' ? 201 : 200);
}

// deno-lint-ignore no-explicit-any
export async function handleTaskStatus(supabaseAdmin: any): Promise<Response> {
  const { data, error } = await supabaseAdmin.rpc('get_coding_task_summary');
  if (error) return jsonResponse({ code: 'summary_failed', error: error.message }, 500);
  return jsonResponse(data, 200);
}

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

function runnerRecord(runner: TaskRunner, body: Record<string, unknown>): Record<string, unknown> {
  const reported = (body.runner && typeof body.runner === 'object' ? body.runner : {}) as Record<string, unknown>;
  const base = { version: short(reported.version, 40), python: short(reported.python, 40) };
  return runner.via === 'github_oidc'
    ? { ...base, via: 'github_oidc', run_id: runner.claims.run_id, run_attempt: runner.claims.run_attempt, sha: runner.claims.sha }
    : { ...base, via: 'admin', user_id: runner.userId };
}

// deno-lint-ignore no-explicit-any
export async function handleTaskQueue(req: Request, supabaseAdmin: any, action: string, runner: TaskRunner): Promise<Response> {
  if (req.method !== 'POST') return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
  const body = await readJson(req, MAX_REPORT_BYTES + 4096);
  if (body instanceof Response) return body;

  if (action === 'task_custody_sweep') {
    const { results, error: sweepError } = await sweepCustody(supabaseAdmin, Math.min(20, Math.max(1, Math.floor(Number(body.limit) || 10))));
    if (sweepError) return jsonResponse({ code: 'custody_failed', error: sweepError }, 500);
    const counts: Record<string, number> = {};
    for (const r of results) counts[r.result] = (counts[r.result] ?? 0) + 1;
    return jsonResponse({ processed: results.length, by_result: counts, results }, 200);
  }

  if (action === 'task_queue_claim') {
    const limit = Math.min(50, Math.max(1, Math.floor(Number(body.limit) || 10)));
    const { data, error } = await supabaseAdmin.rpc('claim_coding_task_validations', { p_limit: limit, p_lease_seconds: 1800 });
    if (error) return jsonResponse({ code: 'claim_failed', error: error.message }, 500);
    const tasks = [];
    for (const t of (data ?? []) as Record<string, unknown>[]) {
      tasks.push({
        task_id: t.task_id,
        package_sha256: t.package_sha256,
        claim_token: t.claim_token,
        attempts: t.attempts,
        url: await r2SignedUrl(String(t.package_key), TASK_LINK_SECONDS),
      });
    }
    return jsonResponse({ tasks, link_seconds: TASK_LINK_SECONDS }, 200);
  }

  const taskId = body.task_id;
  const token = body.claim_token;
  const report = body.report;
  if (typeof taskId !== 'string' || !TASK_ID_RE.test(taskId)) return jsonResponse({ code: 'invalid_task_id' }, 400);
  if (typeof token !== 'string' || !UUID_RE.test(token)) return jsonResponse({ code: 'invalid_claim_token' }, 400);
  if (!report || typeof report !== 'object' || Array.isArray(report)) return jsonResponse({ code: 'invalid_report' }, 400);
  if (JSON.stringify(report).length > MAX_REPORT_BYTES) return jsonResponse({ code: 'report_too_large' }, 413);
  const fp = (report as Record<string, unknown>).fingerprint;
  if (fp !== undefined && (typeof fp !== 'string' || !SHA_RE.test(fp))) return jsonResponse({ code: 'invalid_report' }, 400);
  const { data, error } = await supabaseAdmin.rpc('record_coding_task_validation', {
    p_task_id: taskId,
    p_claim_token: token,
    p_report: report,
    p_runner: runnerRecord(runner, body),
  });
  if (error) return jsonResponse({ code: 'record_failed', error: error.message }, 500);
  if (!data?.ok) return jsonResponse({ code: data?.code ?? 'record_failed' }, 409);
  return jsonResponse({ task_id: taskId, status: data.status, reason: data.reason ?? null }, 200);
}

/** Router entry for an authenticated caller (website session or CLI key).
 *  Everyone may upload (contributors up to TASK_DAILY_LIMIT a day) and, from the website,
 *  read their own tasks; status, delete and the queue are for admins. */
export async function handleTaskRoute(ctx: {
  req: Request;
  action: string;
  caller: { userId: string; isAdmin: boolean; authMethod: string; uploadOnly: boolean };
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any;
}): Promise<Response> {
  const { req, action, caller, supabaseAdmin } = ctx;
  if (action === 'task_upload') {
    if (req.method !== 'POST') return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
    if (!caller.isAdmin) {
      const { data: today, error } = await supabaseAdmin.rpc('coding_task_uploads_today', { p_user: caller.userId });
      if (error) return jsonResponse({ code: 'limit_check_failed', error: error.message }, 500);
      if (Number(today) >= TASK_DAILY_LIMIT) {
        return jsonResponse({ code: 'daily_limit', error: `At most ${TASK_DAILY_LIMIT} task uploads per 24 hours.` }, 429);
      }
    }
    return await handleTaskUpload(req, supabaseAdmin, caller.userId, caller.isAdmin);
  }
  if (action === 'task_mine') {
    if (req.method !== 'GET') return jsonResponse({ code: 'method_not_allowed', allow: ['GET'] }, 405);
    if (caller.authMethod !== 'jwt') return jsonResponse({ error: 'Forbidden: open My coding tasks on the website.' }, 403);
    const { data, error } = await supabaseAdmin.rpc('get_my_coding_tasks', { p_user: caller.userId, p_limit: 200 });
    if (error) return jsonResponse({ code: 'lookup_failed', error: error.message }, 500);
    return jsonResponse(data, 200);
  }
  if (!caller.isAdmin) return jsonResponse({ error: 'Forbidden: coding-task actions require admin role.' }, 403);
  if (action === 'task_status') {
    if (req.method !== 'GET') return jsonResponse({ code: 'method_not_allowed', allow: ['GET'] }, 405);
    return await handleTaskStatus(supabaseAdmin);
  }
  if (TASK_REVIEW_ACTIONS.includes(action)) return await handleTaskReviewRoute(req, action, caller.userId, supabaseAdmin);
  if (action === 'task_delete') {
    if (req.method !== 'POST') return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
    return await handleTaskDelete(req, supabaseAdmin);
  }
  return await handleTaskQueue(req, supabaseAdmin, action, { via: 'admin', userId: caller.userId });
}

// deno-lint-ignore no-explicit-any
async function handleTaskDelete(req: Request, supabaseAdmin: any): Promise<Response> {
  const body = await readJson(req, 4096);
  if (body instanceof Response) return body;
  const taskId = body.task_id;
  if (typeof taskId !== 'string' || !TASK_ID_RE.test(taskId)) return jsonResponse({ code: 'invalid_task_id' }, 400);
  const { data: row, error } = await supabaseAdmin.from('coding_tasks').select('package_key, grader_key').eq('task_id', taskId).maybeSingle();
  if (error) return jsonResponse({ code: 'lookup_failed', error: error.message }, 500);
  if (!row) return jsonResponse({ code: 'not_found' }, 404);
  if (!(await r2Delete(String(row.package_key)))) return jsonResponse({ code: 'storage_delete_failed' }, 502);
  if (row.grader_key && !(await r2Delete(String(row.grader_key)))) return jsonResponse({ code: 'storage_delete_failed' }, 502);
  const { error: delErr } = await supabaseAdmin.from('coding_tasks').delete().eq('task_id', taskId);
  if (delErr) return jsonResponse({ code: 'delete_failed', error: delErr.message }, 500);
  return jsonResponse({ task_id: taskId, deleted: true }, 200);
}
