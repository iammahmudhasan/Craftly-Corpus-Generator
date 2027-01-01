// Hidden-test custody for accepted coding tasks (ADR 0014 section 4).
//
// An accepted upload is split into the environment bundle (task.json, repo/,
// tests/visible/, env/) at tasks/<task_id>/env-<sha>.zip and the grader bundle
// (tests/hidden/, solution/) at tasks-private/<task_id>/grader-<sha>.zip, which
// r2SignedUrl refuses to link. The full upload is then deleted. Only ids and
// counts are returned or logged, never file names or contents.
//
//   POST ?action=task_custody_sweep   task runner (GitHub OIDC) or admin; {limit}: splits accepted
//                                      tasks that are not split yet (the runner calls it every run).

import { sha256Hex } from '../_shared/r2_sigv4.ts';
import { PRIVATE_PREFIX, r2Delete, r2Get, r2PutVerified } from '../_shared/r2_store.ts';
import { writeZip } from '../_shared/zip_write.ts';
import { readZipMembers } from './static_worker.ts';

export const MAX_TASK_PACKAGE_BYTES = 5 * 1024 * 1024;
const MAX_PACKAGE_BYTES = 5 * 1024 * 1024;

export function isGraderPath(name: string): boolean {
  return name.startsWith('tests/hidden/') || name.startsWith('solution/');
}

/** Split package members into the environment part and the grader part (directories dropped). */
export function splitMembers(members: Map<string, Uint8Array>): { env: Map<string, Uint8Array>; grader: Map<string, Uint8Array> } {
  const env = new Map<string, Uint8Array>();
  const grader = new Map<string, Uint8Array>();
  for (const name of [...members.keys()].sort()) {
    if (name.endsWith('/')) continue;
    (isGraderPath(name) ? grader : env).set(name, members.get(name)!);
  }
  return { env, grader };
}

export type CustodyResult = { task_id: string; result: string };

/** Split one accepted task. Safe to repeat: the SQL refuses a second split. */
// deno-lint-ignore no-explicit-any
export async function splitTask(supabaseAdmin: any, task: { task_id: string; package_key: string; package_sha256: string }): Promise<CustodyResult> {
  const { task_id: taskId } = task;
  const raw = await r2Get(task.package_key);
  if (!raw) return { task_id: taskId, result: 'package_missing' };
  if ((await sha256Hex(raw)) !== task.package_sha256) return { task_id: taskId, result: 'package_changed' };
  const { members } = await readZipMembers(raw, MAX_PACKAGE_BYTES, { requireV21Roots: false });
  const { env, grader } = splitMembers(members);

  let envKey = task.package_key;
  let envSha = task.package_sha256;
  let graderKey: string | null = null;
  let graderSha: string | null = null;
  const written: string[] = [];
  if (grader.size > 0) {
    const envZip = await writeZip(env);
    const graderZip = await writeZip(grader);
    envSha = await sha256Hex(envZip);
    graderSha = await sha256Hex(graderZip);
    envKey = `tasks/${taskId}/env-${envSha}.zip`;
    graderKey = `${PRIVATE_PREFIX}${taskId}/grader-${graderSha}.zip`;
    for (const [key, bytes] of [[envKey, envZip], [graderKey, graderZip]] as const) {
      const put = await r2PutVerified(key, bytes);
      if (!put.ok) {
        for (const k of written) await r2Delete(k);
        return { task_id: taskId, result: 'storage_failed' };
      }
      written.push(key);
    }
  }

  const { data, error } = await supabaseAdmin.rpc('record_coding_task_custody', {
    p_task_id: taskId,
    p_package_sha256: task.package_sha256,
    p_env_key: envKey,
    p_env_sha256: envSha,
    p_grader_key: graderKey,
    p_grader_sha256: graderSha,
  });
  if (error || !data?.ok) {
    for (const k of written) await r2Delete(k);
    return { task_id: taskId, result: error ? 'record_failed' : String(data?.code ?? 'record_failed') };
  }
  if (data.previous_package_key && data.previous_package_key !== envKey) await r2Delete(String(data.previous_package_key));
  return { task_id: taskId, result: graderKey ? 'split' : 'nothing_private' };
}

/** Split up to `limit` accepted tasks that still hold their hidden part in the upload. */
// deno-lint-ignore no-explicit-any
export async function sweepCustody(supabaseAdmin: any, limit: number): Promise<{ results: CustodyResult[]; error?: string }> {
  const { data, error } = await supabaseAdmin.rpc('coding_tasks_custody_due', { p_limit: limit });
  if (error) return { results: [], error: error.message };
  const results: CustodyResult[] = [];
  for (const task of (data ?? []) as { task_id: string; package_key: string; package_sha256: string }[]) {
    try {
      results.push(await splitTask(supabaseAdmin, task));
    } catch {
      results.push({ task_id: task.task_id, result: 'split_failed' });
    }
  }
  return { results };
}
