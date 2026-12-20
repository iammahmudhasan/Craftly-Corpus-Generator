/**
 * The review step checks quotes (CORPUS-NOTE-20DEC-NIGHT §2): the review form shows every
 * quote against its exhibit and will not approve a case with a broken quote or an open
 * batch-gate flag; the database refuses that approval too. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

export async function runReviewQuoteChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'review_quotes.mjs');
  await build({ entryPoints: [path.resolve('src/features/review/review.quotes.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'silent' });
  const m = await import(pathToFileURL(outfile).href);
  const texts = { 'exhibits/c1/e1.txt': 'নদী: ফি ৪৫০ টাকা। The fee is 450 taka.' };
  const readText = (p) => texts[p] ?? null;
  const exhibits = [
    { exhibit_id: 'e1', path: 'exhibits/c1/e1.txt' },
    { exhibit_id: 'd1', path: 'exhibits/c1/out.txt', role: 'deliverable' },
    { exhibit_id: 'p1', path: 'exhibits/c1/report.pdf' },
  ];
  const checks = m.checkCaseQuotes({
    exhibits,
    passages: [{ exhibit_id: 'e1', quote: 'ফি ৪৫০ টাকা', char_start: 5, char_end: 16 }],
    citations: [
      { exhibit_id: 'e1', quote: 'The fee is 500 taka.', char_start: 18, char_end: 38 },
      { exhibit_id: 'd1', quote: 'x' },
      { exhibit_id: 'p1', quote: 'y' },
    ],
    noise: [{ exhibit_id: 'e1', quote: 'The fee is' }, { exhibit_id: 'zz', quote: 'z' }],
  }, readText);
  assert.deepEqual(checks.map((q) => q.ok), [true, false, false, false, true, false]);
  assert.equal(checks[1].atSpan, 'The fee is 450 taka.');
  assert.match(checks[2].reason, /deliverable/);
  assert.match(checks[3].reason, /pdf/);
  assert.equal(m.hasBrokenQuote(checks), true);
  assert.equal(m.hasBrokenQuote(checks.slice(0, 1)), false);

  const model = read('src/features/review/review.model.ts');
  assert.match(model, /quoteChecks: checkCaseQuotes\(c, readText\)/);
  assert.match(model, /export function approvalBlockReason/);
  assert.match(read('src/features/review/components/ReviewRubricForm.tsx'), /disabled=\{v\.id === 'approved' && Boolean\(approvalBlock\)\}/);
  assert.match(read('src/features/review/components/ReviewWorkspace.tsx'), /approvalBlock=\{approvalBlockReason\(item\)\}/);
  assert.match(read('src/features/review/review.controller.ts'), /withGateFlags\(items, flags\)/);
  const sql = read('supabase/migrations/20261220060000_review_gate_flags.sql');
  assert.match(sql, /before insert or update of verdict on public\.case_reviews/);
  assert.match(sql, /raise exception 'gate_flagged_case'/);
  assert.ok(read('supabase/schema.sql').includes('create trigger case_reviews_refuse_gate_flagged'), 'schema.sql carries the trigger');
}
