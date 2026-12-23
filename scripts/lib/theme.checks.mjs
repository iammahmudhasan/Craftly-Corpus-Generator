/** Dark mode (docs/decisions/0039): no colour is written in a way the dark palette cannot reach. Run from verify-corpus-sync. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx$/.test(e.name) ? [path.join(dir, e.name)] : []));

export function runThemeChecks() {
  for (const file of files('src')) {
    for (const [line, text] of fs.readFileSync(file, 'utf8').split('\n').entries()) {
      for (const [hex] of text.matchAll(/(?:[\w:[\]()-]*)(?:bg|text|border|ring|fill|stroke)-\[#[0-9a-fA-F]+\]/g)) {
        assert.ok(hex.includes('dark:') || text.includes('theme-fixed'), `${file}:${line + 1} ${hex}: use a named colour, or theme-fixed`);
      }
      assert.doesNotMatch(text, /\bbg-black\/(?:[4-9]\d)\b/, `${file}:${line + 1}: a backdrop is bg-shade, or it turns white in the dark`);
    }
  }
  const css = fs.readFileSync('src/theme.css', 'utf8');
  const names = (block) => new Set([...block.matchAll(/--color-([\w-]+):/g)].map((m) => m[1]));
  const [dark, fixed] = [css.slice(css.indexOf('.dark {'), css.indexOf('.dark .theme-fixed')), css.slice(css.indexOf('.dark .theme-fixed'))].map(names);
  assert.deepEqual([...dark].sort(), [...fixed].sort(), 'theme-fixed gives back every colour that dark changes');
  assert.match(fs.readFileSync('index.html', 'utf8'), /<script src="\/theme\.js"><\/script>/);
  assert.match(fs.readFileSync('src/features/workspace/components/mobile/ProfileHubSection.tsx', 'utf8'), /<ThemeSwitch \/>/);
}
