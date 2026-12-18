// Builds the downloadable single-file CLI, dist/craftly.mjs, after `vite build`.
// It is scripts/craftly-corpus.mjs bundled with its local imports; the Python
// files of the coding-task check are embedded so --task-check works without a clone.
// Served by the website at /craftly.mjs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

export const TASK_CHECK_FILES = [
  'task_check.py', 'task_check_hints.json', 'task_diff.py', 'task_grader.py',
  'task_package.py', 'task_sandbox.py', 'task_validate.py',
];

export function embeddedTaskCheck(root = process.cwd()) {
  const files = Object.fromEntries(
    TASK_CHECK_FILES.map((name) => [name, fs.readFileSync(path.join(root, 'static-suite', name), 'utf8')])
  );
  const version = crypto.createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 16);
  return { version, files };
}

export async function buildCli({ root = process.cwd(), outfile = path.join(root, 'dist', 'craftly.mjs') } = {}) {
  await build({
    entryPoints: [path.join(root, 'scripts', 'craftly-corpus.mjs')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    outfile,
    banner: { js: '#!/usr/bin/env node' },
    define: { __CRAFTLY_TASK_CHECK__: JSON.stringify(embeddedTaskCheck(root)) },
    logLevel: 'silent',
  });
  return outfile;
}

if (import.meta.url === `file://${path.resolve(process.argv[1] ?? '')}`) {
  const out = await buildCli();
  console.log(`built ${path.relative(process.cwd(), out)} (${fs.statSync(out).size} bytes)`);
}
