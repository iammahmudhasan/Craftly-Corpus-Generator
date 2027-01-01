// Admin review of validated coding tasks (ADR 0014, phase 2).
//
//   GET  ?action=task_admin_list[&status=][&review=queue|unreviewed|approved|needs_fix|rejected][&q=][&limit=]
//        totals, per-contributor counts and a filtered task list.
//   GET  ?action=task_package&task_id=   one package opened for review: task.json, every text file by
//        section (repo, visible tests, hidden tests, solution), latest checks and review history.
//        Hidden tests and the fix are shown to admins only; nothing here is logged.
//   POST ?action=task_review             {task_id, verdict: approved|needs_fix|rejected, checklist, note}
//
// The router sends these here only for admins. Nobody reviews their own upload
// (except tasks converted from R12 archives); the SQL enforces it.

import { recordArchiveAccess } from '../_shared/archive_storage.ts';
import { r2Get } from '../_shared/r2_store.ts';
import { sha256Hex } from '../_shared/r2_sigv4.ts';
import { MAX_TASK_PACKAGE_BYTES } from './coding_task_custody.ts';
import { readZipMembers } from './static_worker.ts';
import { jsonResponse, readJson } from './upload_http.ts';

export const TASK_REVIEW_ACTIONS = ['task_admin_list', 'task_package', 'task_review'];
export const MAX_FILE_CHARS = 200_000;
export const MAX_PACKAGE_CHARS = 2_500_000;
const TASK_ID_RE = /^ct-[a-z0-9][a-z0-9-]{2,78}$/;
const STATUSES = ['pending', 'validating', 'accepted', 'rejected'];
const REVIEWS = ['queue', 'unreviewed', 'approved', 'needs_fix', 'rejected'];
const VERDICTS = ['approved', 'needs_fix', 'rejected'];
export const CHECKLIST_KEYS = ['statement_clear', 'not_trivial', 'hidden_tests_fair', 'fix_minimal', 'no_answer_leak', 'realistic_code'];

export type TaskFileSection = 'repo' | 'visible' | 'hidden' | 'solution' | 'other';

export function sectionOf(path: string): { section: TaskFileSection; path: string } {
  if (path.startsWith('repo/')) return { section: 'repo', path: path.slice(5) };
  if (path.startsWith('tests/visible/')) return { section: 'visible', path: path.slice(14) };
  if (path.startsWith('tests/hidden/')) return { section: 'hidden', path: path.slice(13) };
  if (path.startsWith('solution/')) return { section: 'solution', path: path.slice(9) };
  return { section: 'other', path };
}

const ORDER: Record<TaskFileSection, number> = { repo: 0, visible: 1, hidden: 2, solution: 3, other: 4 };

/** Package members as text files for the viewer, with per-file and total size caps. */
export function packageFiles(members: Map<string, Uint8Array>) {
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let spec: unknown = null;
  let budget = MAX_PACKAGE_CHARS;
  const files = [];
  const names = [...members.keys()].filter((n) => !n.endsWith('/')).map((n) => ({ n, ...sectionOf(n) }));
  names.sort((a, b) => ORDER[a.section] - ORDER[b.section] || a.path.localeCompare(b.path));
  for (const { n, section, path } of names) {
    const bytes = members.get(n)!;
    if (n === 'task.json') {
      try {
        spec = JSON.parse(decoder.decode(bytes));
      } catch {
        spec = null;
      }
      continue;
    }
    const full = decoder.decode(bytes);
    const cap = Math.max(0, Math.min(MAX_FILE_CHARS, budget));
    const text = full.slice(0, cap);
    budget -= text.length;
    files.push({ section, path, bytes: bytes.byteLength, text, truncated: text.length < full.length });
  }
  return { spec, files };
}

// deno-lint-ignore no-explicit-any
export async function handleTaskReviewRoute(req: Request, action: string, userId: string, supabaseAdmin: any): Promise<Response> {
  const url = new URL(req.url);
  if (action === 'task_admin_list') {
    if (req.method !== 'GET') return jsonResponse({ code: 'method_not_allowed', allow: ['GET'] }, 405);
    const status = url.searchParams.get('status');
    const review = url.searchParams.get('review');
    const { data, error } = await supabaseAdmin.rpc('get_coding_task_admin_list', {
      p_status: status && STATUSES.includes(status) ? status : null,
      p_review: review && REVIEWS.includes(review) ? review : null,
      p_search: (url.searchParams.get('q') ?? '').slice(0, 80) || null,
      p_limit: Math.min(Math.max(Number(url.searchParams.get('limit')) || 100, 1), 500),
    });
    if (error) return jsonResponse({ code: 'lookup_failed', error: error.message }, 500);
    return jsonResponse(data, 200);
  }
  if (action === 'task_package') {
    if (req.method !== 'GET') return jsonResponse({ code: 'method_not_allowed', allow: ['GET'] }, 405);
    const taskId = url.searchParams.get('task_id') ?? '';
    if (!TASK_ID_RE.test(taskId)) return jsonResponse({ code: 'invalid_task_id' }, 400);
    const { data: detail, error } = await supabaseAdmin.rpc('get_coding_task_admin_detail', { p_task_id: taskId });
    if (error) return jsonResponse({ code: 'lookup_failed', error: error.message }, 500);
    if (!detail) return jsonResponse({ code: 'not_found' }, 404);
    // Before custody the upload holds everything; after it, the environment and grader bundles together.
    const parts: [string, string][] = [[String(detail.package_key), String(detail.custody_at ? detail.env_sha256 : detail.package_sha256)]];
    if (detail.grader_key) parts.push([String(detail.grader_key), String(detail.grader_sha256)]);
    let intact = true;
    const members = new Map<string, Uint8Array>();
    for (const [key, sha] of parts) {
      const bytes = await r2Get(key);
      if (!bytes) return jsonResponse({ code: 'package_missing' }, 404);
      if ((await sha256Hex(bytes)) !== sha) intact = false;
      try {
        const read = await readZipMembers(bytes, MAX_TASK_PACKAGE_BYTES, { requireV21Roots: false });
        for (const [name, data] of read.members) members.set(name, data);
      } catch (err) {
        return jsonResponse({ code: 'unreadable_package', error: err instanceof Error ? err.message : String(err) }, 422);
      }
    }
    const { package_key: _key, grader_key: _grader, uploaded_by, source_ref, ...rest } = detail;
    const ownTask = uploaded_by === userId && !String(source_ref ?? '').startsWith('r12:');
    await recordArchiveAccess(supabaseAdmin, { actor: userId, source: 'task_package' }, 1);
    return jsonResponse({ ...rest, source_ref, own_task: ownTask, intact, ...packageFiles(members) }, 200);
  }
  if (action === 'task_review') {
    if (req.method !== 'POST') return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
    const body = await readJson(req, 8192);
    if (body instanceof Response) return body;
    const { task_id: taskId, verdict, note } = body;
    if (typeof taskId !== 'string' || !TASK_ID_RE.test(taskId)) return jsonResponse({ code: 'invalid_task_id' }, 400);
    if (typeof verdict !== 'string' || !VERDICTS.includes(verdict)) return jsonResponse({ code: 'invalid_verdict' }, 400);
    const raw = (body.checklist && typeof body.checklist === 'object' && !Array.isArray(body.checklist) ? body.checklist : {}) as Record<string, unknown>;
    const checklist = Object.fromEntries(CHECKLIST_KEYS.filter((k) => typeof raw[k] === 'boolean').map((k) => [k, raw[k]]));
    const { data, error } = await supabaseAdmin.rpc('record_coding_task_review', {
      p_task_id: taskId,
      p_reviewer: userId,
      p_verdict: verdict,
      p_checklist: checklist,
      p_note: typeof note === 'string' ? note.slice(0, 2000) : null,
    });
    if (error) return jsonResponse({ code: 'review_failed', error: error.message }, 500);
    if (!data?.ok) {
      const status = data?.code === 'not_found' ? 404 : data?.code === 'own_task' ? 403 : 409;
      return jsonResponse({ code: data?.code ?? 'review_failed' }, status);
    }
    return jsonResponse(data, 200);
  }
  return jsonResponse({ code: 'unknown_action' }, 400);
}
