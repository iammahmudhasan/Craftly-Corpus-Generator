/** What the workspace says is in English (ADR 0070). Run from verify-corpus-sync. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const BANGLA = /[\u0980-\u09FF]/;
/** Bangla as content: the books, and the words the upload rules look for. */
const CONTENT = [
  /^src\/features\/handbooks\/content\//,
  /^src\/features\/r12\//,
  /^src\/lib\/r12Rubric\.ts$/,
  /^supabase\/functions\/corpus-upload\/(r12_\w+|static_worker)\.ts$/,
];

export function runEnglishChecks() {
  const files = ['index.html', 'scripts/lib/auth-email-templates.mjs'];
  for (const root of ['src', 'supabase/functions']) {
    for (const name of fs.readdirSync(root, { recursive: true })) {
      const file = path.posix.join(root, String(name).split(path.sep).join('/'));
      if (/\.(tsx?|css|html|json)$/.test(file) && !CONTENT.some((c) => c.test(file))) files.push(file);
    }
  }
  assert.ok(files.length > 500, 'the files were found');
  for (const file of files) {
    const at = fs.readFileSync(file, 'utf8').split('\n').findIndex((line) => BANGLA.test(line));
    assert.equal(at, -1, `${file}:${at + 1} speaks Bangla; the workspace speaks English`);
  }
  console.log(`PASS: The workspace speaks English (ADR 0070, ${files.length} files)`);
}
