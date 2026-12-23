/**
 * Checks for docs/decisions/0042: no page zoom in chat, and pages that ask a slow server less often.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

async function bundle(tempRoot, entry, name) {
  const outfile = path.join(tempRoot, `${name}.mjs`);
  await build({ entryPoints: [path.resolve(entry)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}

export async function runQuickPagesChecks(tempRoot) {
  // Chat, meetings and calls do not zoom; other pages do, and a photo has a zoom of its own.
  assert.match(read('src/App.tsx'), /useNoZoom\(activeSection === 'chat' \|\| activeSection === 'meetings'\)/);
  assert.match(read('src/features/chat/calls/components/CallScreen.tsx'), /useNoZoom\(!small\)/);
  assert.match(read('src/index.css'), /html\.no-zoom \{\s*touch-action: pan-x pan-y;/);
  assert.doesNotMatch(read('index.html'), /user-scalable|maximum-scale/, 'pages with something to read keep the zoom');
  const z = await bundle(tempRoot, 'src/lib/pictureZoom.ts', 'picture-zoom');
  const grown = z.zoomAt(z.WHOLE, 2, 100, 50);
  assert.deepEqual(grown, { scale: 2, x: -100, y: -50 }, 'the point under the finger stays there');
  assert.equal(z.zoomAt(z.WHOLE, 99, 0, 0).scale, z.MAX_ZOOM);
  const frame = { w: 400, h: 800 };
  assert.deepEqual(z.held({ scale: 2, x: 999, y: 999 }, { w: 400, h: 300 }, frame), { scale: 2, x: 200, y: 0 }, 'it cannot be pushed off the screen');
  assert.equal(z.held({ scale: 0.4, x: 5, y: 5 }, frame, frame), z.WHOLE);
}
