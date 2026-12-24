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
  const phone = JSON.parse(read('public/manifest.webmanifest'));
  const desk = JSON.parse(read('public/manifest-desktop.webmanifest'));
  assert.deepEqual({ ...phone, icons: 0 }, { ...desk, icons: 0 }, 'the two manifests differ only in the icons');
  assert.equal(phone.background_color, '#fefefe');
  for (const i of [...phone.icons, ...desk.icons].filter((i) => i.src !== '/craftly-blank.png')) {
    const png = fs.readFileSync(`public${i.src}`);
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, i.sizes);
  }
  // Chrome on Android: the smallest icon that is large enough, else the largest; `maskable` first, then `any`.
  const chosen = (ideal, min) => {
    for (const purpose of ['maskable', 'any']) {
      const fit = phone.icons.filter((i) => i.purpose === purpose).map((i) => ({ src: i.src, px: parseInt(i.sizes, 10) })).filter((i) => i.px >= min(purpose)).sort((a, b) => a.px - b.px);
      if (fit.length) return (fit.find((i) => i.px >= ideal) ?? fit.at(-1)).src;
    }
    return null;
  };
  for (let density = 1; density <= 5; density += 0.0625) {
    assert.equal(chosen(Math.round(128 * density), () => Math.round(16 * density)), '/craftly-blank.png', `Android's screen at ${density}: white`);
    assert.equal(chosen(Math.round(83 * density), (purpose) => (purpose === 'maskable' ? 83 : 0)), '/craftly-app.png', `home screen at ${density}: the logo`);
  }
  assert.ok(html.indexOf('rel="manifest"') < html.indexOf('/theme.js'), 'theme.js finds the manifest link');
  // docs/decisions/0055: Chrome says once, early, that the page can be installed; the icon is one file.
  assert.match(read('src/main.tsx'), /watchInstall\(\);[\s\S]*createRoot/);
  assert.ok(html.includes('rel="icon" type="image/png" sizes="512x512" href="/craftly-app.png"'));
}
