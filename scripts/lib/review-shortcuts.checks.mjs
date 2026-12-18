/**
 * Checks for the review keyboard shortcuts: the key map (plain keys never fire while
 * typing, Ctrl/⌘+Enter always saves), criterion movement, and the form wiring.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

const press = (key, over = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, typing: false, ...over });

export async function runReviewShortcutChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'review-shortcuts-model.mjs');
  await esbuild({ entryPoints: [path.resolve('src/features/review/reviewShortcuts.model.ts')], outfile, bundle: true, platform: 'node', format: 'esm' });
  const m = await import(pathToFileURL(outfile).href);
  const k = (key, over) => m.reviewShortcut(press(key, over));

  assert.deepEqual(k('3'), { kind: 'score', score: 3 });
  assert.equal(k('6'), null);
  assert.equal(k('0'), null);
  assert.deepEqual(k('ArrowDown'), { kind: 'move', step: 1 });
  assert.deepEqual(k('k'), { kind: 'move', step: -1 });
  assert.deepEqual(k('A'), { kind: 'verdict', verdict: 'approved' });
  assert.deepEqual(k('f'), { kind: 'verdict', verdict: 'needs_fix' });
  assert.deepEqual(k('r'), { kind: 'verdict', verdict: 'rejected' });
  assert.deepEqual(k('n'), { kind: 'notes' });
  assert.deepEqual(k('s'), { kind: 'skip' });
  assert.deepEqual(k('?'), { kind: 'help' });
  assert.equal(k('Escape'), null, 'Esc outside a text field is left to the browser');

  // Typing a note must never score, judge or skip.
  for (const key of ['1', '5', 'a', 'f', 'r', 'n', 's', 'j', '?', 'ArrowDown']) {
    assert.equal(k(key, { typing: true }), null, `${key} must type text in the notes box`);
  }
  assert.deepEqual(k('Escape', { typing: true }), { kind: 'blur' });
  assert.deepEqual(k('Enter', { ctrlKey: true, typing: true }), { kind: 'submit' });
  assert.deepEqual(k('Enter', { metaKey: true }), { kind: 'submit' });
  assert.equal(k('Enter'), null, 'plain Enter never submits');
  assert.equal(k('r', { ctrlKey: true }), null, 'browser shortcuts (Ctrl+R) are left alone');
  assert.equal(k('a', { metaKey: true }), null);

  assert.equal(m.moveCriterion(0, -1, 6), 0);
  assert.equal(m.moveCriterion(5, 1, 6), 5);
  assert.equal(m.moveCriterion(2, 1, 6), 3);
  assert.equal(m.nextUnscored(0, [true, false, false]), 1);
  assert.equal(m.nextUnscored(1, [false, true, true]), 0, 'wraps to an earlier empty criterion');
  assert.equal(m.nextUnscored(1, [true, true, true]), 2);
  assert.equal(m.nextUnscored(2, [true, true, true]), 2);

  const keys = m.SHORTCUT_HELP.map((s) => s.keys).join(' ');
  for (const label of ['1 – 5', 'A / F / R', 'Ctrl + Enter', 'S', '?']) assert.ok(keys.includes(label), `help lists ${label}`);

  const form = fs.readFileSync(path.resolve('src/features/review/components/ReviewRubricForm.tsx'), 'utf8');
  assert.match(form, /useReviewShortcuts\(!saving,/, 'shortcuts pause while a review is saving');
  assert.match(form, /requestSubmit\(\)/, 'Ctrl+Enter goes through the normal form validation');
  const queue = fs.readFileSync(path.resolve('src/features/review/components/ReviewQueuePanel.tsx'), 'utf8');
  assert.match(queue, /onSkipRequest=\{\(\) => setSkipOpen\(true\)\}/, 'S opens the skip reasons, it never skips silently');
}
