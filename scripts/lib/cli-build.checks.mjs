/**
 * Checks for the downloadable single-file CLI (scripts/build-cli.mjs, served at /craftly.mjs):
 * it builds, runs on its own, embeds the coding-task check, and the contributor guide uses it.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export async function runCliBuildChecks(tempRoot) {
  const { buildCli, embeddedTaskCheck, TASK_CHECK_FILES } = await import(pathToFileURL(path.resolve('scripts/build-cli.mjs')).href);
  const outfile = path.join(tempRoot, 'cli-download', 'craftly.mjs');
  await buildCli({ outfile });
  const text = fs.readFileSync(outfile, 'utf8');
  assert.ok(text.startsWith('#!/usr/bin/env node'));
  const embedded = embeddedTaskCheck();
  for (const name of TASK_CHECK_FILES) assert.ok(embedded.files[name]?.length > 0, name);
  assert.ok(text.includes(embedded.version));
  // Every module the check imports is embedded.
  const imports = new Set();
  for (const name of TASK_CHECK_FILES.filter((n) => n.endsWith('.py'))) {
    for (const m of embedded.files[name].matchAll(/^\s*from (task_[a-z_]+) import/gm)) imports.add(`${m[1]}.py`);
  }
  for (const mod of imports) assert.ok(TASK_CHECK_FILES.includes(mod), `missing ${mod}`);

  // Runs from an empty folder (no repository next to it).
  const help = execFileSync(process.execPath, [outfile, '--help'], { cwd: path.dirname(outfile), encoding: 'utf8' });
  assert.match(help, /Craftly Corpus CLI/);

  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.match(pkg.scripts.build, /vite build && node scripts\/build-cli\.mjs$/);
  const constants = fs.readFileSync('src/features/cli/cli.constants.ts', 'utf8');
  assert.match(constants, /curl -fsSLO \$\{cliUrl\}/);
  assert.match(constants, /node craftly\.mjs --task-upload/);
  const tasks = fs.readFileSync('scripts/lib/cli-tasks.mjs', 'utf8');
  assert.match(tasks, /__CRAFTLY_TASK_CHECK__/);

  await checkDownloadedNames(tempRoot);
  await checkTaskCheckFolder();
}

/** A name from the server is a name: no command, and nothing outside the folder (docs/decisions/0077). */
async function checkDownloadedNames(tempRoot) {
  const cli = await import(pathToFileURL(path.resolve('scripts/craftly-corpus.mjs')).href);
  for (const [name, want] of [['corpus_000012.zip', 'corpus_000012.zip'], ['../../.ssh/a.zip', 'a.zip'], ['..\\..\\a.zip', 'a.zip'], ['a"$(id)`id`;%PATH%.zip', 'a_(id)_id_PATH_.zip'],
    ['হিসাব বই.zip', 'হিসাব বই.zip'], ['..', 'x.zip'], ['', 'x.zip'], [null, 'x.zip'], ['-rf', 'rf']]) assert.equal(cli.localFileName(name, 'x.zip'), want);
  const dir = path.join(tempRoot, 'cli-names $(touch ran)');
  const before = process.cwd();
  // A ZIP of one stored file, a.txt: "hi".
  const zip = Buffer.from('UEsDBBQAAAAAAAAAIVisKpPYAgAAAAIAAAAFAAAAYS50eHRoaVBLAQIUAxQAAAAAAAAAIVisKpPYAgAAAAIAAAAFAAAAAAAAAAAAAACAAQAAAABhLnR4dFBLBQYAAAAAAQABADMAAAAlAAAAAAA=', 'base64');
  const server = http.createServer((req, res) =>
    req.url.startsWith('/file') ? res.end(zip) : res.end(JSON.stringify({ reference: { original_filename: '../x$(touch ran).zip', download_url: `http://127.0.0.1:${server.address().port}/file`, file_size_bytes: zip.length } })));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  fs.mkdirSync(path.join(dir, 'in'), { recursive: true });
  process.chdir(dir);
  try {
    const got = await cli.fetchAuditReference({ apiUrl: `http://127.0.0.1:${server.address().port}`, apiKey: 'k', outDir: 'in', extract: true, extractDir: 'data' });
    assert.ok(got);
    assert.deepEqual(fs.readdirSync('in'), ['x_(touch ran).zip']);
    assert.equal(fs.readFileSync('data/a.txt', 'utf8'), 'hi');
    assert.deepEqual(fs.readdirSync('.').sort(), ['data', 'in'], 'nothing ran, and nothing was written outside the folder');
  } finally {
    process.chdir(before);
    server.close();
  }
  assert.doesNotMatch(fs.readFileSync('scripts/craftly-corpus.mjs', 'utf8'), /\bexecSync\b|shell: true/);
}

/** The Python check is written to a folder nobody could have prepared. */
async function checkTaskCheckFolder() {
  const { resolveCheckScript } = await import(pathToFileURL(path.resolve('scripts/lib/cli-tasks.mjs')).href);
  const embedded = { version: 'v1', files: { 'task_check.py': 'print(1)\n', 'task_grader.py': '' } };
  const script = [resolveCheckScript(embedded, '/nowhere'), resolveCheckScript(embedded, '/nowhere')];
  assert.notEqual(script[0], script[1]);
  for (const file of script) {
    assert.equal(fs.readFileSync(file, 'utf8'), 'print(1)\n');
    assert.ok(path.dirname(file).startsWith(path.join(os.tmpdir(), 'craftly-task-check-')));
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.dirname(file)).mode & 0o077, 0, 'for its owner only');
  }
}
