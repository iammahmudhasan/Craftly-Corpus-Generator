// The Work section (docs/decisions/0029): counting a member's days, the review queue and leave rules.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

async function load(tempRoot, file, name) {
  const outfile = path.join(tempRoot, `${name}.mjs`);
  await build({ entryPoints: [path.resolve(file)], bundle: true, platform: 'node', format: 'esm', outfile });
  return import(pathToFileURL(outfile).href);
}

export async function runWorkSectionChecks(tempRoot) {
  const lib = await load(tempRoot, 'src/lib/workspaceWork.ts', 'workLib');
  const model = await load(tempRoot, 'src/features/workspace/workSection.model.ts', 'workSectionModel');
  assert.deepEqual(lib.WORK_TABS.map((t) => t.id), ['submit', 'my-work', 'attendance', 'leave', 'review']);

  // With the member's own upload days, the rows on the page (everybody's, for a CEO) are not counted.
  const metrics = lib.mergeWorkIntoHomeMetrics({
    uploadRows: ['2026-12-01', '2026-12-02', '2026-12-03'].map((d, i) => ({ id: `x${i}`, created_at: `${d}T09:00:00Z`, status: 'completed', is_trashed: false })),
    uploadDays: [{ day: '2026-12-09', uploads: 4, finished: 2 }, { day: '2026-12-08', uploads: 1, finished: 0 }],
    workTasks: [],
    attendanceRecords: [{ id: 'a', user_id: 'me', attendance_date: '2026-12-07', status: 'half_day', note: '' }],
    currentUserId: 'me',
    nowMs: Date.parse('2026-12-09T10:00:00Z'),
  });
  assert.deepEqual([metrics.totalAttendanceDays, metrics.totalTaskDays, metrics.currentStreakDays, metrics.activeDays30Count], [3, 1, 3, 3]);
  assert.equal(metrics.attendanceHistoryEntries[0].detail, '4 corpus uploads');

  const leave = (o) => lib.validateLeaveRequest({ startDate: '2026-12-10', endDate: '2026-12-12', reason: 'Family visit', existing: [o] });
  assert.match(leave({ start_date: '2026-12-12', end_date: '2026-12-14', status: 'pending' }), /waiting leave/);
  assert.match(leave({ start_date: '2026-12-01', end_date: '2026-12-10', status: 'approved' }), /approved leave/);
  assert.equal(leave({ start_date: '2026-12-10', end_date: '2026-12-12', status: 'cancelled' }), null);
  assert.equal(leave({ start_date: '2026-12-13', end_date: '2026-12-14', status: 'pending' }), null);
  assert.equal(model.leaveDays('2026-12-31', '2027-01-02'), 3);
  assert.equal(model.leaveDays('2026-12-02', '2026-12-01'), 0);

  const task = (id, by, status, at) => ({ id, submitted_by: by, status, created_at: at });
  const queue = model.reviewQueue(
    [task('new', 'b', 'submitted', '2'), task('old', 'c', 'in_review', '1'), task('own', 'me', 'submitted', '3'), task('done', 'b', 'accepted', '0')],
    [{ id: 'l1', requester_id: 'b', status: 'pending', created_at: '1' }, { id: 'l2', requester_id: 'b', status: 'cancelled', created_at: '1' }],
    'me'
  );
  assert.deepEqual(queue.tasks.map((t) => t.id), ['old', 'new'], 'oldest first, never the own work');
  assert.deepEqual([queue.leaves.length, queue.decidedLeaves.length, queue.decidedTasks.length], [1, 0, 1]);

  assert.deepEqual(model.monthGrid('2026-12').slice(0, 3), [null, null, '2026-12-01']);
  assert.equal(model.monthGrid('2028-02').filter(Boolean).length, 29);
  assert.equal(model.monthGrid('2026-12').length % 7, 0);
  assert.equal(model.shiftMonth('2026-12', 1), '2027-01');
  assert.equal(model.shiftMonth('2026-01', -1), '2025-12');

  const sql = fs.readFileSync(path.resolve('supabase/migrations/20261222260000_work_section.sql'), 'utf8');
  assert.match(sql, /IF cardinality\(v_approvers\) > 0 THEN/, 'nobody to tell must not mean everybody');
  assert.match(sql, /f\.status::TEXT = 'verified'/);
  assert.match(sql, /NEW := OLD;\s+NEW\.status := v_status;/);
  assert.match(sql, /FUNCTION public\.my_upload_days[\s\S]*?SECURITY INVOKER/);
}
