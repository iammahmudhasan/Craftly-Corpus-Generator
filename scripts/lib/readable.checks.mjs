/** Everybody can read and reach everything (docs/decisions/0071): contrast, dialogs, names of buttons. Run from verify-corpus-sync. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx$/.test(e.name) ? [path.join(dir, e.name)] : []));

/** Light of a colour written as #rrggbb or oklch(L% C H), as WCAG counts it. */
function light(colour) {
  const hex = colour.match(/^#(..)(..)(..)$/);
  if (hex) {
    const [r, g, b] = hex.slice(1).map((h) => parseInt(h, 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const [, L, C, H] = colour.match(/^oklch\(([\d.]+)% ([\d.]+) ([\d.]+|none)\)$/).map((v) => Number(v) || 0);
  const [a, b] = [C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)];
  const l = (L / 100 + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L / 100 - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L / 100 - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  const [R, G, B] = rgb.map((v) => Math.min(1, Math.max(0, v)));
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}
const contrast = (x, y) => {
  const [a, b] = [light(x), light(y)].sort((p, q) => q - p);
  return (a + 0.05) / (b + 0.05);
};

/** Dark in the light theme too: here the pale grey is the readable one. */
const DARK_PARTS = /features\/(mfa|meetings)\/|chat\/calls\/|MessageBubble|VoicePlayer|MobileTopBar|CorpusLeaderboardCard|CliGuideTabs/;
/** Dialogs over the whole screen, with their own keys: nothing else can be reached behind a call, a meeting or a picture. */
const WHOLE_SCREEN = ['ModalBox.tsx', 'MeetingRoom.tsx', 'meetUi.tsx', 'MediaViewer.tsx', 'CallScreen.tsx', 'CallCenter.tsx'];

export function runReadableChecks() {
  assert.ok(Math.abs(contrast('#000000', '#ffffff') - 21) < 0.01 && Math.abs(contrast('oklch(55.2% 0.016 285.938)', '#ffffff') - 4.83) < 0.03, 'the ruler is right');
  const css = fs.readFileSync('src/theme.css', 'utf8');
  const [base, dark, fixed] = [css.slice(0, css.indexOf('.dark {')), css.slice(css.indexOf('.dark {'), css.indexOf('.dark .theme-fixed')), css.slice(css.indexOf('.dark .theme-fixed'))]
    .map((block) => new Map([...block.matchAll(/--color-([\w-]+): ([^;]+);/g)].map((m) => [m[1], m[2]])));
  const readable = (ink, papers, where) => papers.forEach((p) => assert.ok(contrast(ink, p) >= 4.5, `${where}: ${ink} on ${p} is ${contrast(ink, p).toFixed(2)}, needed 4.5`));
  readable(base.get('zinc-500'), ['#ffffff', base.get('paper'), base.get('field'), '#f4f4f5'], 'small grey text, light');
  readable(dark.get('zinc-500'), ['white', 'paper', 'field', 'zinc-50', 'zinc-100'].map((n) => dark.get(n)), 'small grey text, dark');
  assert.equal(fixed.get('zinc-500'), base.get('zinc-500'), 'the light grey is the same in theme-fixed');

  for (const file of files('src')) {
    for (const [i, line] of fs.readFileSync(file, 'utf8').split('\n').entries()) {
      const at = `${file}:${i + 1}`;
      if (!DARK_PARTS.test(file)) assert.doesNotMatch(line, /(?<!disabled:)(?<!hover:)text-zinc-400/, `${at}: text-zinc-400 is too pale on white (2.6 : 1), use text-zinc-500`);
      assert.doesNotMatch(line, /\bbg-(?:amber|red)-500\b(?!\/)[^'"`]*\btext-white\b/, `${at}: white letters need amber-700 or red-600`);
      if (/role="(?:alert)?dialog"/.test(line)) assert.ok(WHOLE_SCREEN.some((n) => file.endsWith(n)), `${at}: a dialog is a ModalBox, so the keyboard goes into it, stays and comes back`);
      const scrolls = line.match(/<pre [^>]*overflow-(?:auto|x-auto)/);
      if (scrolls) assert.match(scrolls[0], /tabIndex=\{0\}/, `${at}: a box that scrolls must be reachable with the keyboard`);
    }
  }
  const modal = fs.readFileSync('src/components/ModalBox.tsx', 'utf8');
  for (const part of ["role=\"dialog\" aria-modal=\"true\"", 'el.focus(', 'before.focus(', "e.key === 'Tab'", 'open.at(-1) !== el']) {
    assert.ok(modal.includes(part) || modal.includes(part.replace('===', '!==')), `ModalBox: ${part}`);
  }
  assert.match(fs.readFileSync('src/features/review/components/ReviewSection.tsx', 'utf8'), /<h1[^>]*>Not open to you<\/h1>/, 'a closed page has a title too');
}
