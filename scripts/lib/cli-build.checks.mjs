/**
 * Checks for the downloadable single-file CLI (scripts/build-cli.mjs, served at /craftly.mjs):
 * it builds, runs on its own, embeds the coding-task check, and the contributor guide uses it.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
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
}
