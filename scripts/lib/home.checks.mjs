// Home and the cover of Work (docs/decisions/0032): what waits, whom we greet, and who may see which numbers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

export async function runHomeChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'todayModel.mjs');
  await build({ entryPoints: [path.resolve('src/features/workspace/today.model.ts')], bundle: true, platform: 'node', format: 'esm', outfile });
  const model = await import(pathToFileURL(outfile).href);

  const waiting = model.waitingItems({ scope: 'all', unplaced: 56, join_requests: 0, feedback: 1, feedback_title: 'Dark theme' }, 2, 3, 0);
  assert.deepEqual(waiting.map((i) => [i.id, i.count]), [['signups', 2], ['tasks', 3], ['unplaced', 56], ['feedback', 1]]);
  assert.equal(waiting[1].tab, 'review');
  assert.deepEqual(model.waitingItems({ scope: 'unit', people: 4, present: 1 }, 0, 0, 0), []);

  assert.deepEqual(['Mahmud Hasan', 'Md. Rafi Khan', 'MD', 'Mohammad  Shadhin'].map(model.firstName), ['Mahmud', 'Rafi', 'MD', 'Shadhin']);
  assert.deepEqual(model.peopleDots(17, 80), { total: 80, filled: 17 });
  assert.deepEqual(model.peopleDots(1, 5000), { total: 160, filled: 1 }, 'somebody came, so one dot is lit');
  assert.deepEqual(model.peopleDots(0, 0), { total: 0, filled: 0 });
  assert.deepEqual(model.lastDays('2027-01-01', 3), ['2026-12-30', '2026-12-31', '2027-01-01']);

  // A member's own attendance: the share of the seven days up to each point, from their first marked day.
  const own = model.presence(['2026-12-20', '2026-12-18', '2026-12-18'], '2026-12-21');
  assert.deepEqual([own.total, own.percent, own.days.length], [2, 67, 14], 'today does not count against them before it is marked');
  assert.equal(own.days[13].day, '2026-12-20');
  assert.equal(model.presence(['2026-12-21'], '2026-12-21').percent, 100);
  assert.equal(model.presence(['2026-12-01'], '2026-12-21').percent, 0);
  const week = ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'];
  assert.equal(model.presence(['2026-12-01', ...week], '2026-12-26').percent, 100, 'a Friday off costs nothing');
  assert.equal(model.presence(['2026-12-01', ...week.slice(1)], '2026-12-25').percent, 83, 'five of six working days');
  assert.equal(model.presence(['2026-12-25'], '2026-12-25').percent, 100, 'who came on a Friday is not at zero');
  assert.deepEqual([model.presence([], '2026-12-21').total, model.presence([], '2026-12-21').percent], [0, 0]);
  assert.ok(model.smoothLine([0, 100, 100, 0], 60, 100).match(/ -?[\d.]+/g).every((n) => Number(n) >= 0 && Number(n) <= 100), 'the line stays in its box');

  const metricsFile = path.join(tempRoot, 'homeMetrics.mjs');
  await build({ entryPoints: [path.resolve('src/features/workspace/workspaceMetrics.model.ts')], bundle: true, platform: 'node', format: 'esm', outfile: metricsFile });
  const { mergeWorkIntoHomeMetrics } = await import(pathToFileURL(metricsFile).href);
  const streak = (days) => mergeWorkIntoHomeMetrics({ uploadRows: [], workTasks: [], attendanceRecords: days.map((d) => ({ user_id: 'u', attendance_date: d, status: 'present', note: '' })), currentUserId: 'u', uploadDays: [], nowMs: Date.parse('2026-12-27T12:00:00Z') }).currentStreakDays;
  assert.equal(streak(['2026-12-23', '2026-12-24', '2026-12-26', '2026-12-27']), 4, 'a Friday off does not end the streak');
  assert.equal(streak(['2026-12-23', '2026-12-26', '2026-12-27']), 2, 'a missed Thursday does');

  const units = model.allUnits([{ key: 'operations', members: 12, present: 6 }, { key: 'marketing', members: 3, present: 2 }]);
  assert.deepEqual(units.map((u) => u.key).sort(), ['engineering_research', 'finance', 'human_resources', 'marketing', 'operations', 'public_relations'], 'a department without people is listed too');
  assert.equal(units[0].present, 6);

  const task = (id, status, created_at, notes = id) => ({ id, status, created_at, notes, attachments: [{ name: 'report.pdf' }] });
  const work = model.recentWork([task('a', 'accepted', '4'), task('b', 'needs_revision', '1'), task('c', 'submitted', '3', ' First line\nSecond'), task('d', 'accepted', '2'), task('e', 'in_review', '5', '')]);
  assert.deepEqual(work.map((t) => t.title), ['b', 'report.pdf', 'a'], 'what must be changed comes first');

  // A page that is loaded again starts with the last answer; of another day only what does not belong to that day.
  const whole = { scope: 'all', people: 100, present: 40, units: [], uploads: [], unplaced: 45 };
  assert.equal(model.todayFrom({ day: '2026-12-24', today: whole }, '2026-12-24'), whole);
  assert.deepEqual(model.todayFrom({ day: '2026-12-23', today: whole }, '2026-12-24'), { scope: 'all', people: 100, unplaced: 45 });
  assert.equal(model.todayFrom(null, '2026-12-24'), null);
  const src = (p) => fs.readFileSync(path.resolve('src', p), 'utf8');
  assert.match(src('features/workspace/sections/home/HomeSection.tsx'), /tasks=\{props\.workKnown \? ctrl\.myTasks : null\}/, 'a list that is not here yet is not called empty');
  // workspace_today counts the people somebody leads, never that person: marking the own day must be seen elsewhere.
  assert.match(src('features/workspace/sections/home/HomeNumbers.tsx'), /leads \? 'of them here today' : 'here today'/);
  assert.match(src('features/workspace/sections/home/HomeSection.tsx'), /scope === 'unit' && ctrl\.isMarkedToday \? <div[^>]*><WorkTodayCard ctrl=\{ctrl\} \/>/, 'a chief sees that the own day is marked');
  assert.match(src('lib/userScopedCaches.ts'), /forgetSeen\(\);/, 'signing out removes the kept numbers');

  const sql = fs.readFileSync(path.resolve('supabase/migrations/20261223020000_workspace_today.sql'), 'utf8');
  assert.equal(fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8').includes(sql.trim()), true, 'schema.sql must contain the workspace_today migration verbatim');
  assert.match(sql, /IF NOT \(SELECT private\.is_current_user_ceo\(\)\) THEN[\s\S]*?RETURN jsonb_build_object\('scope', NULL\)/, 'a member learns nothing about others');
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.workspace_today\(TEXT\) FROM PUBLIC, anon/);
}
