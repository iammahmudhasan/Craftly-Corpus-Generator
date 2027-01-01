/**
 * The score beside the leaderboard (ADR 0063): what it is made of, who counts as augmented, and that
 * only a CEO gets it. The SQL runs in CI job `schema` (member-quality.sql). Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

export async function runMemberQualityChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'memberQuality.mjs');
  await build({ entryPoints: [path.resolve('src/features/leaderboard/quality.model.ts')], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent' });
  const { scoreMember, sortMembers, labelFor, formatPct } = await import(pathToFileURL(outfile).href);
  const row = (name, over = {}) => ({
    user_id: name, name, avatar_url: null, position: null, archives: 10, old_archives: 0, cases: 1000, compared: 1000, repeated: 0, augmented_archives: 0,
    week_compared: 0, week_repeated: 0, checked: 1000, failed: 0, flagged: 0, refused_attempts: 0, reviewed: 0, approved: 0, last_upload_at: null, ...over,
  });
  assert.equal(scoreMember(row('best')).score, 100);
  assert.equal(scoreMember(row('copies', { repeated: 900 })).score, 55);
  assert.equal(scoreMember(row('unchecked', { checked: 0 })).score, 70, 'what nobody could check earns nothing');
  assert.equal(scoreMember(row('broken', { flagged: 500, failed: 100 })).score, 87);
  const blank = scoreMember(row('blank', { compared: 0 }));
  assert.deepEqual([blank.score, blank.label, blank.augmentedPct], [null, 'unknown', null], 'not measured is not zero');
  assert.deepEqual([0, 4.9, 5, 19.9, 20, 88, null].map(labelFor), ['original', 'original', 'partly', 'partly', 'augmented', 'augmented', 'unknown']);
  const people = [row('few', { cases: 60, compared: 60, checked: 60 }), row('mid', { repeated: 300, archives: 99 }), row('top')].map(scoreMember);
  assert.deepEqual(sortMembers(people, 'score').map((m) => m.name), ['top', 'mid', 'few'], 'sixty cases do not lead the list');
  assert.equal(sortMembers(people, 'archives')[0].name, 'mid');
  assert.equal(sortMembers(people, 'augmented')[0].name, 'mid');
  assert.deepEqual([null, 0, 2.44, 88.5].map(formatPct), ['–', '0%', '2.4%', '89%']);

  const sql = read('supabase/migrations/20270101030000_member_quality_board.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql holds the migration verbatim');
  assert.match(sql, /IF NOT \(SELECT private\.is_current_user_ceo\(\)\) THEN\s+RAISE EXCEPTION/);
  assert.match(read('src/components/CorpusLeaderboardCard.tsx'), /isCeo && showScores \? <MemberQualityPanel \/>/);
  assert.doesNotMatch(read('src/features/leaderboard/quality.controller.ts'), /(local|session)Storage/, 'the scores are not kept in the browser');
  console.log('PASS: The member score is for CEOs only and says what it is made of (ADR 0063)');
}
