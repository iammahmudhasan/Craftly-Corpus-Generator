/**
 * Checks for the coding-task CLI commands (scripts/lib/cli-tasks.mjs), the generator
 * prompt and the shared fix hints. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

export async function runCliTaskChecks() {
  const m = await import(pathToFileURL(path.resolve('scripts/lib/cli-tasks.mjs')).href);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craftly-cli-tasks-'));
  const savedExit = process.exitCode;
  const savedLog = console.log;
  const savedErr = console.error;
  console.log = () => {};
  console.error = () => {};
  try {
    const zip = path.join(dir, 'ct-a-0001.zip');
    fs.writeFileSync(zip, Buffer.from('PK\u0005\u0006'.padEnd(22, '\0'), 'binary'));

    // No task flag: nothing runs.
    assert.equal(await m.runTaskCommand(['--stats'], {}), false);

    // --task-check runs the Python checker isolated (-I) and passes the trust flag through.
    const calls = [];
    const exec = (cmd, args) => { calls.push([cmd, ...args]); };
    assert.equal(await m.runTaskCommand(['--task-check', zip, '--trust-local-code'], { exec }), true);
    assert.equal(calls[0][0], 'python3');
    assert.equal(calls[0][1], '-I');
    assert.match(calls[0][2], /static-suite[\\/]task_check\.py$/);
    assert.ok(calls[0].includes('--trust-local-code'));
    assert.equal(process.exitCode, 0);
    const failing = () => { const e = new Error('x'); e.status = 1; throw e; };
    await m.runTaskCommand(['--task-check', zip], { exec: failing });
    assert.equal(process.exitCode, 1);

    // --task-upload needs a key, posts the ZIP to corpus-upload?action=task_upload.
    await m.runTaskCommand(['--task-upload', zip], {});
    assert.equal(process.exitCode, 1);
    let sent;
    const fetchImpl = async (url, init) => {
      sent = { url, init };
      return new Response(JSON.stringify({ code: 'created', task_id: 'ct-a-0001', status: 'pending' }), { status: 201 });
    };
    await m.runTaskCommand(['--task-upload', zip], { apiUrl: 'https://x.supabase.co/functions/v1/corpus-api', apiKey: 'k', fetchImpl });
    assert.equal(sent.url, 'https://x.supabase.co/functions/v1/corpus-upload?action=task_upload');
    assert.equal(sent.init.method, 'POST');
    assert.equal(sent.init.headers.Authorization, 'Bearer k');
    assert.equal(sent.init.headers['Content-Type'], 'application/zip');
    assert.equal(process.exitCode, 0);

    // Oversized packages never leave the machine.
    const big = path.join(dir, 'big.zip');
    fs.writeFileSync(big, Buffer.alloc(m.MAX_TASK_PACKAGE_BYTES + 1));
    sent = null;
    const r = await m.uploadTaskPackage({ apiUrl: 'https://x/functions/v1/corpus-upload', apiKey: 'k', filePath: big, fetchImpl });
    assert.equal(r.status, 413);
    assert.equal(sent, null);
  } finally {
    console.log = savedLog;
    console.error = savedErr;
    process.exitCode = savedExit;
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // CLI wiring: task commands run before the admin-only paths need anything else.
  const cli = read('scripts/craftly-corpus.mjs');
  assert.match(cli, /if \(await runTaskCommand\(args, \{ apiUrl, apiKey \}\)\) return;/);

  // One source of fix hints for the website and the local check.
  const hints = JSON.parse(read('static-suite/task_check_hints.json'));
  for (const id of ['V0', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V11', 'D', 'R']) assert.ok(hints[id], id);
  assert.match(read('src/features/tasks/tasks.constants.ts'), /from '\.\.\/\.\.\/\.\.\/static-suite\/task_check_hints\.json'/);

  // The generator prompt the website links to exists and states the hard rules.
  const prompt = read('public/Craftly-Task-Generator-Prompt.md');
  for (const needle of ['craftly-task/1', 'solution/patch.diff', 'tests/hidden/', 'fail_to_pass', 'pass_to_pass', '--task-check']) {
    assert.ok(prompt.includes(needle), needle);
  }
  assert.match(read('src/features/tasks/tasks.constants.ts'), /TASK_GENERATOR_PROMPT_PATH = '\/Craftly-Task-Generator-Prompt\.md'/);
}
