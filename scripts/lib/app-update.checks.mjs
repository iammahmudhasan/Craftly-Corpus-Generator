/**
 * Open tabs notice a new deploy (src/features/appUpdate): the build bakes in an id and writes
 * app-version.json; the page loads the new version by itself unless work would be lost (docs/decisions/0066).
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

export async function runAppUpdateChecks(tempRoot) {
  const vite = fs.readFileSync('vite.config.ts', 'utf8');
  assert.match(vite, /__APP_BUILD_ID__: JSON\.stringify\(APP_BUILD_ID\)/);
  assert.match(vite, /fileName: 'app-version\.json'/);
  assert.match(vite, /VERCEL_GIT_COMMIT_SHA/);
  const src = (f) => fs.readFileSync(f, 'utf8');
  const ctrl = src('src/features/appUpdate/appUpdate.controller.ts');
  assert.match(ctrl, /if \(waiting && !isAppReloadHeld\(\) && !hasUnsavedWork\(\)\) loadVersion\(waiting\);/, 'work is never lost');
  assert.equal(ctrl.split('loadVersion(').length, 2, 'one way to load');
  assert.match(src('src/features/appUpdate/appUpdate.service.ts'), /mayLoadVersion\([\s\S]*showBoot\(true\)[\s\S]*location\.reload\(\)/);
  // The same version does not load again and again when the old page keeps coming.
  const out = path.join(tempRoot, 'app-update-model.mjs');
  await build({ entryPoints: [path.resolve('src/features/appUpdate/appUpdate.model.ts')], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  const { mayLoadVersion, isStaleBuild } = await import(pathToFileURL(out).href);
  assert.equal(mayLoadVersion('b', null, 1e9), true);
  assert.equal(mayLoadVersion('b', `b ${1e9 - 60_000}`, 1e9), false);
  assert.equal(mayLoadVersion('b', `b ${1e9 - 11 * 60_000}`, 1e9), true);
  assert.equal(mayLoadVersion('c', `b ${1e9 - 1000}`, 1e9), true, 'a newer one may');
  assert.equal(isStaleBuild('a', null), false, 'no answer is not a new version');
  // What is shown only once stays until it is copied.
  for (const f of ['src/features/cli/cli.controller.ts', 'src/features/mfa/verification.controller.ts']) assert.match(src(f), /useHoldReload\(/, f);
  assert.match(fs.readFileSync('src/features/appUpdate/appUpdate.service.ts', 'utf8'), /cache: 'no-store'/);
  const queue = fs.readFileSync('src/features/uploads/useUploadQueue.ts', 'utf8');
  assert.match(queue, /holdAppReload\(true\)/);
  assert.match(fs.readFileSync('src/App.tsx', 'utf8'), /useAppUpdate\(inside \|\| \(!user && !booting && !isPasswordRecovery\)\)/);
  assert.match(fs.readFileSync('src/features/uploads/uploadDiagnostics.model.ts', 'utf8'), /app_build: currentBuildId\(\)/);
  if (fs.existsSync('dist/app-version.json')) {
    const { build: id } = JSON.parse(fs.readFileSync('dist/app-version.json', 'utf8'));
    assert.ok(typeof id === 'string' && id.length >= 8);
  }
}
