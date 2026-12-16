/**
 * Checks for admin case review: the pure review model (both archive formats, sampling,
 * form rules) and the SQL guarantees (admin-only, no self-review). Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

export async function runReviewChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'review-model.mjs');
  await esbuild({ entryPoints: [path.resolve('src/features/review/review.model.ts')], outfile, bundle: true, platform: 'node', format: 'esm' });
  const m = await import(pathToFileURL(outfile).href);
  const enc = new TextEncoder();

  // r12.1 archive: cases.jsonl + exhibits/<cid>/... ; review.verdict is reported back as self-reported.
  const r12 = new Map([
    ['cases.jsonl', enc.encode(JSON.stringify({
      case_id: 'b1-0001', task: 'reasoning.math', language: 'bn', difficulty: 4,
      review: { reviewer: 'craftly-qa-01', verdict: 'approved' },
      messages: [
        { role: 'user', content: 'Q' },
        { role: 'assistant', content: '', tool_calls: [{ id: 'c1', name: 'doc.read', arguments: { exhibit_id: 'e1' } }] },
        { role: 'tool', tool_call_id: 'c1', content: 'data' },
      ],
      exhibits: [{ exhibit_id: 'e1', path: 'exhibits/b1-0001/e1.txt' }, { exhibit_id: 'e2', path: 'exhibits/missing.txt' }],
      answer: '16,250',
    }) + '\n')],
    ['exhibits/b1-0001/e1.txt', enc.encode('Stipend register')],
  ]);
  const [c] = m.parseArchiveCases(r12);
  assert.equal(c.caseId, 'b1-0001');
  assert.equal(c.task, 'reasoning.math');
  assert.equal(c.selfReportedVerdict, 'approved');
  assert.equal(c.messages[1].toolCalls[0].name, 'doc.read');
  assert.equal(c.exhibits[0].text, 'Stipend register');
  assert.equal(c.exhibits[1].text, null);
  assert.equal(c.answer, '16,250');

  // v22 archive: CASES.jsonl with id/track and exhibits[].id.
  const v22 = new Map([
    ['CASES.jsonl', enc.encode(JSON.stringify({ id: 'v22-a', track: 'learning', language: 'bn', messages: [{ role: 'user', content: 'প্রশ্ন' }], exhibits: [{ id: 'E1', title: 'Memo', path: 'cases/v22-a/exhibits/E1.txt' }] }) + '\n\nnot json\n')],
    ['cases/v22-a/exhibits/E1.txt', enc.encode('মেমো')],
  ]);
  const v = m.parseArchiveCases(v22);
  assert.equal(v.length, 1);
  assert.equal(v[0].caseId, 'v22-a');
  assert.equal(v[0].task, 'learning');
  assert.equal(v[0].exhibits[0].id, 'E1');
  assert.equal(v[0].exhibits[0].text, 'মেমো');
  assert.deepEqual(m.parseArchiveCases(new Map([['manifest.json', enc.encode('{}')]])), []);

  // Sampling is distinct, bounded and stable per seed.
  const pool = Array.from({ length: 30 }, (_, i) => i);
  const s1 = m.pickSampleCases(pool, 3, 'upload-1');
  assert.equal(new Set(s1).size, 3);
  assert.deepEqual(m.pickSampleCases(pool, 3, 'upload-1'), s1);
  assert.equal(m.pickSampleCases(pool, 99, 'x').length, 30);

  // Form rules mirror submit_case_review(): all six scores, a verdict, notes unless approved.
  const full = { correctness: 5, grounding: 4, naturalness: 4, language: 3, difficulty: 4, usefulness: 5 };
  assert.equal(m.overallScore(full), 4.17);
  assert.equal(m.overallScore({ correctness: 5 }), null);
  assert.match(m.reviewFormError({ correctness: 5 }, 'approved', ''), /Score every criterion/);
  assert.match(m.reviewFormError(full, null, ''), /verdict/);
  assert.match(m.reviewFormError(full, 'rejected', '  '), /Explain/);
  assert.equal(m.reviewFormError(full, 'approved', ''), null);
  assert.equal(m.describeReviewError('ERROR: cannot_review_own_archive'), 'You cannot review your own archive.');

  // SQL: migration and schema.sql carry the same admin-only, no-self-review guarantees.
  const migration = fs.readFileSync(path.resolve('supabase/migrations/20261217090000_case_reviews.sql'), 'utf8');
  const schema = fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8');
  assert.equal(schema.includes(migration.trim()), true, 'schema.sql must contain the case_reviews migration verbatim');
  for (const needle of [
    'CONSTRAINT case_reviews_not_self CHECK (author_id <> reviewer_id)',
    "RAISE EXCEPTION 'cannot_review_own_archive'",
    'REVOKE ALL ON public.case_reviews FROM PUBLIC, anon, authenticated;',
    "ARRAY['correctness', 'grounding', 'naturalness', 'language', 'difficulty', 'usefulness']",
  ]) {
    assert.equal(migration.includes(needle), true, needle);
  }
  assert.equal((migration.match(/IF NOT private\.is_current_user_admin\(\) THEN/g) || []).length, 2);
  assert.equal(migration.includes('IF v_reviewer IS NULL OR NOT private.is_current_user_admin() THEN'), true);
}
