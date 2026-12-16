/**
 * Checks for admin case review: the pure review model (both archive formats, sampling,
 * form rules, assignments, highlights, feedback summary) and the SQL guarantees of the
 * review pipeline (admin-only, blind, no self-review, gold, double review). Run from verify-corpus-sync.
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
  assert.match(m.reviewFormError(full, 'rejected', 'bad', []), /defect tag/);
  assert.match(m.reviewFormError(full, 'rejected', '  ', ['wrong_answer']), /Explain/);
  assert.equal(m.reviewFormError(full, 'needs_fix', 'fix it', ['wrong_answer']), null);
  assert.equal(m.reviewFormError(full, 'approved', ''), null);
  assert.equal(m.describeReviewError('ERROR: cannot_review_own_archive'), 'You cannot review your own archive.');
  assert.match(m.describeReviewError('archive_taken'), /Another admin/);

  // Claimed assignments must all be found in the archive.
  const parsed = [c, v[0]];
  assert.deepEqual(m.matchAssignments([{ assignment_id: 'a1', case_id: 'v22-a' }], parsed).map((i) => i.assignmentId), ['a1']);
  assert.equal(m.matchAssignments([{ assignment_id: 'a1', case_id: 'gone' }], parsed), null);

  // Highlights: trimmed, de-duplicated, capped at 20, rendered as non-overlapping marks.
  let hl = m.addHighlight([], 2, '  total is 45 ');
  hl = m.addHighlight(hl, 2, 'total is 45');
  hl = m.addHighlight(hl, 2, '   ');
  assert.deepEqual(hl, [{ message_index: 2, quote: 'total is 45', note: '' }]);
  let many = [];
  for (let i = 0; i < 25; i++) many = m.addHighlight(many, 0, `q${i}`);
  assert.equal(many.length, 20);
  const segs = m.segmentByHighlights('The total is 45 taka.', [...hl, { message_index: 2, quote: 'is 4', note: '' }, { message_index: 1, quote: 'The', note: '' }], 2);
  assert.deepEqual(segs, [{ text: 'The ', mark: -1 }, { text: 'total is 45', mark: 0 }, { text: ' taka.', mark: -1 }]);
  assert.deepEqual(m.segmentByHighlights('', [], 0), [{ text: '', mark: -1 }]);

  // Contributor feedback summary: disputed cases are "under review" and never counted as read/unread.
  const fbOut = path.join(tempRoot, 'review-feedback-model.mjs');
  await esbuild({ entryPoints: [path.resolve('src/features/review/reviewFeedback.model.ts')], outfile: fbOut, bundle: true, platform: 'node', format: 'esm' });
  const fb = await import(pathToFileURL(fbOut).href);
  const row = (over) => ({ status: 'reviewed', final_verdict: 'approved', final_overall: 4, error_tags: [], acknowledged_at: null, ...over });
  const sum = fb.summariseFeedback([
    row({}),
    row({ final_verdict: 'needs_fix', final_overall: 3, error_tags: ['wrong_answer', 'translationese'], acknowledged_at: 'x' }),
    row({ final_verdict: 'rejected', final_overall: 2, error_tags: ['wrong_answer'] }),
    row({ status: 'disputed', final_verdict: null, final_overall: 3.3 }),
  ]);
  assert.deepEqual(
    { total: sum.total, unread: sum.unread, approved: sum.approved, needsFix: sum.needsFix, rejected: sum.rejected, underReview: sum.underReview, avg: sum.avgOverall },
    { total: 4, unread: 2, approved: 1, needsFix: 1, rejected: 1, underReview: 1, avg: 3 }
  );
  assert.deepEqual(sum.topTags[0], { tag: 'wrong_answer', count: 2 });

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

  // Review pipeline v2 and contributor feedback: in schema.sql verbatim, with their guarantees.
  const pipeline = fs.readFileSync(path.resolve('supabase/migrations/20261217120000_review_pipeline.sql'), 'utf8');
  const feedback = fs.readFileSync(path.resolve('supabase/migrations/20261217130000_review_feedback.sql'), 'utf8');
  assert.equal(schema.includes(pipeline.trim()), true, 'schema.sql must contain the review_pipeline migration verbatim');
  assert.equal(schema.includes(feedback.trim()), true, 'schema.sql must contain the review_feedback migration verbatim');
  for (const needle of [
    'DROP FUNCTION IF EXISTS public.next_review_archive(UUID[]);',
    'DROP FUNCTION IF EXISTS public.submit_case_review(UUID, TEXT, JSONB, TEXT, TEXT, TEXT, TEXT);',
    "RAISE EXCEPTION 'archive_taken'",
    "RAISE EXCEPTION 'assignment_not_yours'",
    "RAISE EXCEPTION 'error_tags_required'",
    'FOR UPDATE SKIP LOCKED',
    "interval '45 minutes'",
    'CONSTRAINT case_quality_disputed_has_no_verdict',
    'CREATE TRIGGER trg_case_review_history',
    "'Reviewer ' || rn",
    'AND g.source_reviewer_id IS DISTINCT FROM v_me',
  ]) {
    assert.equal(pipeline.includes(needle), true, needle);
  }
  // The blind queue never returns who wrote the case.
  const nextTask = pipeline.slice(pipeline.indexOf('CREATE OR REPLACE FUNCTION public.next_review_task()'), pipeline.indexOf('CREATE OR REPLACE FUNCTION public.claim_review_cases'));
  assert.equal(/author_name|author_id|full_name/.test(nextTask.slice(0, nextTask.indexOf('LANGUAGE plpgsql'))), false, 'next_review_task must stay blind');
  // Every new table is RLS-protected and writable only through functions.
  for (const table of ['case_review_history', 'review_gold_cases', 'review_assignments', 'review_skips', 'case_adjudications', 'case_quality']) {
    assert.equal(pipeline.includes(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`), true, `${table} RLS`);
    assert.equal(pipeline.includes(`REVOKE ALL ON public.${table} FROM PUBLIC, anon, authenticated;`), true, `${table} revoke`);
  }
  // SQL error tags match the TypeScript constants.
  const sqlTags = pipeline.match(/case_review_error_tags\(\)[\s\S]*?SELECT ARRAY\[([\s\S]*?)\]::TEXT\[\]/)[1].match(/'([a-z_]+)'/g).map((t) => t.slice(1, -1));
  const consts = fs.readFileSync(path.resolve('src/features/review/review.constants.ts'), 'utf8');
  const tsTags = [...consts.matchAll(/\{ id: '([a-z_]+)', label:/g)].map((x) => x[1]).filter((t) => !['approved', 'needs_fix', 'rejected'].includes(t));
  assert.deepEqual([...tsTags].sort(), [...sqlTags].sort(), 'error tags differ between SQL and TypeScript');
  assert.equal(feedback.includes("CASE WHEN q.status = 'disputed' THEN ARRAY[]::TEXT[]"), true, 'disputed feedback hides notes');
  assert.equal(feedback.includes('WHERE q.author_id = v_me'), true, 'feedback is author-only');
}
