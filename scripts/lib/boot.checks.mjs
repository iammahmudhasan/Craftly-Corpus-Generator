// The opening screen (docs/decisions/0054): it is in index.html, outside #root, and can always end.
import assert from 'node:assert/strict';
import fs from 'node:fs';

export function runBootChecks() {
  const read = (f) => fs.readFileSync(f, 'utf8');
  const html = read('index.html');
  assert.ok(html.indexOf('id="boot"') > 0 && html.indexOf('id="boot"') < html.indexOf('<div id="root"></div>'), 'outside #root and before it');
  const masks = [...html.matchAll(/<mask id="(cl\d)"/g)].map((m) => m[1]);
  assert.equal(masks.length, 7, 'one mask for every letter of Craftly');
  for (const id of masks) assert.ok(html.includes(`mask="url(#${id})"`));
  const ends = [...html.matchAll(/--a:([\d.]+)s;--t:([\d.]+)s/g)].map((m) => Number(m[1]) + Number(m[2]));
  assert.equal(ends.length, 9);
  assert.ok(Math.max(...ends) <= 1.7, 'the word is not longer than it was agreed');
  assert.match(html, /prefers-reduced-motion/);
  assert.match(read('src/features/boot/boot.service.ts'), /Promise\.race\(\[Promise\.all\(ends\)/, 'a tab in the background does not keep the screen');
  for (const f of ['src/features/workspace/components/mobile/MobileTopBar.tsx', 'src/components/WorkspaceSidebar.tsx', 'src/components/AuthScreen.tsx', 'src/features/conduct/components/ConductScreen.tsx']) {
    assert.equal(read(f).split('data-wordmark').length, 2, `${f} says where the word goes`);
  }
  assert.match(read('src/index.css'), /\.font-pacifico \{\s+font-feature-settings: 'calt' 0;/, 'the y of the logo on the page too');
  const { icons, background_color } = JSON.parse(read('public/manifest.webmanifest'));
  assert.equal(background_color, '#ffffff');
  assert.deepEqual(icons.map((i) => i.purpose), ['any', 'maskable']);
  for (const i of icons) {
    const png = fs.readFileSync(`public${i.src}`);
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, i.sizes);
  }
}
