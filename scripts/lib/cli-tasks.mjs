// Coding-task commands of the corpus CLI (ADR 0014, phase 2):
//   --task-check <zip|dir> [--trust-local-code] [--out-zip <path>] [--make-patch <fixed-repo>]   local check, no key
//   --task-upload <zip|dir>                                          upload with CRAFTLY_CLI_KEY
// Both work with a contributor's upload-only key; nothing here lists or downloads data.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveUploadEndpointUrl } from './cli-upload.mjs';
import { reportCliUploadFailure } from './cli-bug-report.mjs';

const REPO_CHECK_SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../static-suite/task_check.py');

/**
 * Path of task_check.py. In a clone it is static-suite/; the downloadable single-file CLI
 * (scripts/build-cli.mjs) embeds the Python files and writes them to a temp folder of its own,
 * new every time: under a name that can be guessed, somebody else on the computer could put
 * their own code there first.
 */
export function resolveCheckScript(embedded = typeof __CRAFTLY_TASK_CHECK__ === 'undefined' ? null : __CRAFTLY_TASK_CHECK__, repoScript = REPO_CHECK_SCRIPT) {
  if (fs.existsSync(repoScript) || !embedded) return repoScript;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craftly-task-check-'));
  process.once('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(embedded.files)) fs.writeFileSync(path.join(dir, name), text);
  return path.join(dir, 'task_check.py');
}
export const MAX_TASK_PACKAGE_BYTES = 5 * 1024 * 1024;

function argValue(args, flag) {
  const i = args.indexOf(flag);
  if (i >= 0 && args[i + 1] && !args[i + 1].startsWith('--')) return args[i + 1];
  const eq = args.find((a) => a.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : '';
}

/** Run the Python author check; returns its exit code (0 = ready to upload). */
export function runTaskCheck(target, { trustLocalCode = false, outZip = '', makePatch = '', exec = execFileSync } = {}) {
  const pyArgs = ['-I', resolveCheckScript(), path.resolve(target)];
  if (trustLocalCode) pyArgs.push('--trust-local-code');
  if (outZip) pyArgs.push('--out-zip', path.resolve(outZip));
  if (makePatch) pyArgs.push('--make-patch', path.resolve(makePatch));
  try {
    exec('python3', pyArgs, { stdio: 'inherit' });
    return 0;
  } catch (err) {
    return typeof err?.status === 'number' ? err.status : 1;
  }
}

/** POST one package ZIP to `corpus-upload?action=task_upload`. */
export async function uploadTaskPackage({ apiUrl, apiKey, filePath, fetchImpl = fetch }) {
  const bytes = fs.readFileSync(filePath);
  if (bytes.length === 0 || bytes.length > MAX_TASK_PACKAGE_BYTES) {
    return { ok: false, status: 413, body: { code: 'package_too_large', max_bytes: MAX_TASK_PACKAGE_BYTES } };
  }
  const res = await fetchImpl(`${deriveUploadEndpointUrl(apiUrl)}?action=task_upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/zip' },
    body: bytes,
  });
  const parsed = await res.json().catch(() => null);
  // gatewayError: corpus-upload did not record this failure (no x-craftly-diagnostic header), so the CLI reports it.
  const gatewayError = !res.ok && res.headers?.get?.('x-craftly-diagnostic') !== 'recorded';
  return { ok: res.ok, status: res.status, body: parsed ?? {}, gatewayError };
}

/** Handle --task-check / --task-upload. Returns true when one of them ran. */
export async function runTaskCommand(args, { apiUrl, apiKey, exec, fetchImpl } = {}) {
  const checkTarget = argValue(args, '--task-check');
  const uploadTarget = argValue(args, '--task-upload');
  if (!checkTarget && !uploadTarget) return false;
  const trustLocalCode = args.includes('--trust-local-code');

  if (checkTarget) {
    process.exitCode = runTaskCheck(checkTarget, { trustLocalCode, outZip: argValue(args, '--out-zip'), makePatch: argValue(args, '--make-patch'), exec });
    return true;
  }
  if (!apiUrl || !apiKey) {
    console.error('Set CRAFTLY_CORPUS_URL (or VITE_SUPABASE_URL) and CRAFTLY_CLI_KEY to upload.');
    process.exitCode = 1;
    return true;
  }
  let filePath = path.resolve(uploadTarget);
  let tmpDir = '';
  if (fs.statSync(filePath).isDirectory()) {
    // A directory is checked first and zipped by the checker, then the ZIP is uploaded.
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'craftly-task-'));
    const zipPath = path.join(tmpDir, `${path.basename(filePath)}.zip`);
    const code = runTaskCheck(filePath, { trustLocalCode, outZip: zipPath, exec });
    if (code !== 0 || !fs.existsSync(zipPath)) {
      console.error('Fix the package before upload (see the check above).');
      await reportCliUploadFailure({
        apiUrl, apiKey, fileName: `${path.basename(filePath)}.zip`, stage: 'preflight', errorCode: 'task_check_failed',
        errorMessage: `Local task check refused the package ${path.basename(filePath)} (exit ${code}); run --task-check for the list.`,
        kind: 'content', fetchImpl,
      });
      process.exitCode = code || 1;
      fs.rmSync(tmpDir, { recursive: true, force: true });
      return true;
    }
    filePath = zipPath;
  }
  try {
    let result;
    try {
      result = await uploadTaskPackage({ apiUrl, apiKey, filePath, fetchImpl });
    } catch (err) {
      await reportCliUploadFailure({
        apiUrl, apiKey, fileName: path.basename(filePath), stage: 'cli_upload', errorCode: 'task_upload_network',
        errorMessage: `Task upload did not reach the server: ${err instanceof Error ? err.message : String(err)}`, fetchImpl,
      });
      throw err;
    }
    if (result.gatewayError) {
      await reportCliUploadFailure({
        apiUrl, apiKey, fileName: path.basename(filePath), stage: 'cli_upload', errorCode: `task_upload_http_${result.status}`,
        errorMessage: `Task upload failed before the server could answer (HTTP ${result.status}).`, fetchImpl,
      });
    }
    console.log(JSON.stringify({ status: result.status, ...result.body }, null, 2));
    if (result.ok) console.log('Uploaded. See the result under My coding tasks on the website within about 10 minutes.');
    process.exitCode = result.ok ? 0 : 1;
  } finally {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  return true;
}
