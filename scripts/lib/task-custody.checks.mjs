/**
 * Checks for hidden-test custody (ADR 0014 section 4): the split of an accepted
 * package into environment and grader bundles, the ZIP writer, the private R2
 * prefix that never gets a download link, and the custody SQL.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

async function bundle(tempRoot, entry, name) {
  const outfile = path.join(tempRoot, name);
  await build({ entryPoints: [path.resolve(entry)], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}

export async function runTaskCustodyChecks(tempRoot) {
  const custody = await bundle(tempRoot, 'supabase/functions/corpus-upload/coding_task_custody.ts', 'task_custody.mjs');
  const zip = await bundle(tempRoot, 'supabase/functions/_shared/zip_write.ts', 'zip_write.mjs');
  const worker = await bundle(tempRoot, 'supabase/functions/corpus-upload/static_worker.ts', 'static_worker_zip.mjs');
  const enc = (s) => new TextEncoder().encode(s);

  // Hidden tests and the fix go to the grader bundle; everything else, minus directories, to the environment.
  const members = new Map([
    ['task.json', enc('{}')], ['repo/', enc('')], ['repo/a.py', enc('a')], ['tests/visible/test_v.py', enc('v')],
    ['tests/hidden/test_h.py', enc('h')], ['solution/patch.diff', enc('--- a')], ['env/requirements.txt', enc('')],
  ]);
  const { env, grader } = custody.splitMembers(members);
  assert.deepEqual([...env.keys()], ['env/requirements.txt', 'repo/a.py', 'task.json', 'tests/visible/test_v.py']);
  assert.deepEqual([...grader.keys()], ['solution/patch.diff', 'tests/hidden/test_h.py']);
  assert.equal(custody.isGraderPath('tests/hiddenx/a.py'), false);

  // The writer's output reads back byte for byte, and the same members give the same bytes.
  assert.equal(zip.crc32(enc('abc')), 0x352441c2);
  const big = enc('line\n'.repeat(400));
  const files = new Map([['repo/big.py', big], ['task.json', enc('{"a":1}')], ['empty', new Uint8Array(0)]]);
  const a = await zip.writeZip(files);
  const b = await zip.writeZip(files);
  assert.deepEqual(a, b);
  assert.ok(a.length < big.length);
  const back = await worker.readZipMembers(a, 5 * 1024 * 1024, { requireV21Roots: false });
  assert.deepEqual(new TextDecoder().decode(back.members.get('repo/big.py')), 'line\n'.repeat(400));
  assert.equal(back.members.get('empty').length, 0);

  // Private objects never get a signed link; archive_links' path rule cannot name them either.
  const r2 = read('supabase/functions/_shared/r2_store.ts');
  assert.match(r2, /export const PRIVATE_PREFIX = 'tasks-private\/';/);
  assert.match(r2, /if \(key\.startsWith\(PRIVATE_PREFIX\)\) throw new Error/);
  const links = await bundle(tempRoot, 'supabase/functions/corpus-upload/archive_links_handler.ts', 'archive_links_custody.mjs');
  assert.equal(links.canOpenArchive({ userId: 'u', isAdmin: true }, 'tasks-private/ct-abc/grader-x.zip'), false);

  // The runner and admins can sweep; the runner calls it after every run and prints counts only.
  const routes = read('supabase/functions/corpus-upload/coding_task_routes.ts');
  assert.match(routes, /TASK_RUNNER_ACTIONS = \[[^\]]*'task_custody_sweep'/);
  assert.match(routes, /previous_grader_key/);
  assert.match(routes, /select\('package_key, grader_key'\)/);
  const runner = read('static-suite/task_runner.py');
  assert.match(runner, /"task_custody_sweep"/);
  assert.match(runner, /print\(json\.dumps\(\{"custody": totals\}\)\)/);

  // The review viewer reads both bundles.
  const review = read('supabase/functions/corpus-upload/coding_task_review_routes.ts');
  assert.match(review, /detail\.grader_key/);

  // SQL: custody columns, the private prefix constraint, and both copies in sync.
  const mig = read('supabase/migrations/20261218014000_coding_task_custody.sql');
  const schema = read('supabase/schema.sql');
  for (const doc of [mig, schema]) {
    assert.match(doc, /grader_key TEXT UNIQUE\s+CHECK \(grader_key LIKE 'tasks-private\/%'/);
    assert.match(doc, /FUNCTION public\.record_coding_task_custody\(/);
    assert.match(doc, /'previous_grader_key', v_row\.grader_key/);
    assert.match(doc, /GRANT EXECUTE ON FUNCTION public\.coding_tasks_custody_due\(INTEGER\) TO service_role;/);
  }
}
