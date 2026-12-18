/**
 * Checks for the review priority plan: the pure model (summary, progress) and the SQL
 * guarantees of the review_priority migration (calibration first, R12 archives only,
 * never the caller's own uploads, admin-only plan without names, schema.sql in sync).
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

const MIGRATION = 'supabase/migrations/20261218019000_review_priority.sql';

function row(over) {
  return {
    rank: 1, phase: 'calibrate', archives: 10, r12_archives: 10, share_of_r12: 0.1,
    reviewed: 0, in_progress: 0, needed: 10, tier: 'new', is_me: false, ...over,
  };
}

export async function runReviewPriorityChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'review-priority-model.mjs');
  await esbuild({ entryPoints: [path.resolve('src/features/review/reviewPriority.model.ts')], outfile, bundle: true, platform: 'node', format: 'esm' });
  const m = await import(pathToFileURL(outfile).href);

  assert.equal(m.CALIBRATION_CASES, 10);
  assert.equal(m.calibrationProgress({ reviewed: 4, in_progress: 3 }), 0.7);
  assert.equal(m.calibrationProgress({ reviewed: 12, in_progress: 0 }), 1);
  const s = m.summarisePriority([
    row({ r12_archives: 50, share_of_r12: 0.5, is_me: true, needed: 7 }),
    row({ r12_archives: 30, share_of_r12: 0.3, phase: 'calibrated', reviewed: 10, needed: 0 }),
    row({ r12_archives: 15, share_of_r12: 0.15, needed: 4 }),
    row({ r12_archives: 5, share_of_r12: 0.05, phase: 'in_review', needed: 0, in_progress: 10 }),
    row({ r12_archives: 0, share_of_r12: 0, phase: 'no_r12' }),
  ]);
  assert.equal(s.contributors, 4, 'contributors without R12 data do not count');
  assert.equal(s.calibrated, 1);
  assert.equal(s.calibratedShare, 0.3);
  assert.equal(s.reviewsNeeded, 11);
  assert.equal(s.reviewsNeededByOthers, 7, "the caller's own uploads need another admin");
  assert.ok(Math.abs(s.topThreeShare - 0.95) < 1e-9);

  const sql = fs.readFileSync(path.resolve(MIGRATION), 'utf8');
  const schema = fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8');
  assert.ok(schema.includes(sql.trim()), 'review_priority migration must be in schema.sql verbatim');
  assert.match(sql, /GREATEST\(10 - COALESCE\(d\.n, 0\) - COALESCE\(o\.n, 0\), 0\)/, 'calibration needs 10 cases minus reviewed and in progress');
  assert.match(sql, /REVOKE ALL ON FUNCTION private\.review_calibration\(\) FROM PUBLIC, anon, authenticated;/);

  const next = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.next_review_task()'), sql.indexOf('CREATE OR REPLACE FUNCTION public.review_priority_plan()'));
  assert.match(next, /NOT private\.is_current_user_admin\(\)/, 'next_review_task stays admin-only');
  assert.match(next, /rc\.needed > 0 AND rc\.user_id <> v_me/, 'calibration never picks the caller');
  assert.match(next, /ORDER BY[^;]*r12_archives DESC[\s\S]{0,40}LIMIT 3/, 'calibration picks among the top three R12 contributors');
  assert.match(next, /cd\.is_r12 OR NOT pk\.r12_only/, 'calibration reviews R12 archives only');
  assert.equal((next.match(/uploaded_by <> v_me/g) ?? []).length >= 3, true, 'no self-review anywhere in the queue');

  const plan = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.review_priority_plan()'));
  assert.match(plan, /NOT private\.is_current_user_admin\(\)/, 'priority plan is admin-only');
  const returns = plan.slice(plan.indexOf('RETURNS TABLE'), plan.indexOf('LANGUAGE'));
  assert.doesNotMatch(returns, /name|email|user_id|uploaded_by/i, 'the plan must not reveal who a contributor is');
  assert.match(plan, /REVOKE ALL ON FUNCTION public\.review_priority_plan\(\) FROM PUBLIC, anon;/);
  assert.match(plan, /GRANT EXECUTE ON FUNCTION public\.review_priority_plan\(\) TO authenticated;/);

  const panel = fs.readFileSync(path.resolve('src/features/review/components/ReviewPriorityPanel.tsx'), 'utf8');
  assert.doesNotMatch(panel, /display_name|full_name|email/, 'the priority panel shows no names');
  const section = fs.readFileSync(path.resolve('src/features/review/components/ReviewSection.tsx'), 'utf8');
  assert.match(section, /id: 'priority'/, 'the Review page has a Priority tab');
}
