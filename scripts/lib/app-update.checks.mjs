/**
 * Open tabs notice a new deploy (src/features/appUpdate): the build bakes in an id and writes
 * app-version.json; the tab polls it and reloads when hidden unless an upload queue is on screen.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';

export function runAppUpdateChecks() {
  const vite = fs.readFileSync('vite.config.ts', 'utf8');
  assert.match(vite, /__APP_BUILD_ID__: JSON\.stringify\(APP_BUILD_ID\)/);
  assert.match(vite, /fileName: 'app-version\.json'/);
  assert.match(vite, /VERCEL_GIT_COMMIT_SHA/);
  const ctrl = fs.readFileSync('src/features/appUpdate/appUpdate.controller.ts', 'utf8');
  assert.match(ctrl, /known && !isAppReloadHeld\(\)\) window\.location\.reload\(\)/);
  assert.match(fs.readFileSync('src/features/appUpdate/appUpdate.service.ts', 'utf8'), /cache: 'no-store'/);
  const queue = fs.readFileSync('src/features/uploads/useUploadQueue.ts', 'utf8');
  assert.match(queue, /holdAppReload\(true\)/);
  assert.match(fs.readFileSync('src/App.tsx', 'utf8'), /<AppUpdateBanner \/>/);
  assert.match(fs.readFileSync('src/features/uploads/uploadDiagnostics.model.ts', 'utf8'), /app_build: currentBuildId\(\)/);
  if (fs.existsSync('dist/app-version.json')) {
    const { build } = JSON.parse(fs.readFileSync('dist/app-version.json', 'utf8'));
    assert.ok(typeof build === 'string' && build.length >= 8);
  }
}
