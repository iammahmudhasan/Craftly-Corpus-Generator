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

/** Nothing that runs by itself is attached to work (docs/decisions/0083). */
async function attachmentChecks(tempRoot, lib) {
  const a = await load(tempRoot, 'src/features/workspace/workAttachment.model.ts', 'workAttachment');
  const taken = (name) => a.workAttachmentRefusal(name) === null;
  for (const name of ['report.pdf', 'Photo.JPG', 'কাজ.docx', 'part.step', 'main.py', 'site.zip']) assert.ok(taken(name), name);
  for (const name of ['setup.exe', 'report.pdf.exe', 'a.js', 'a.html', 'a.svg', 'a.ps1', 'a.bat', 'a.lnk', 'a.docm', 'a.doc', 'a.apk', 'README', 'a.pdf ', 'a.constructor', 'a.', '']) assert.ok(!taken(name), name);
  assert.match(a.workAttachmentRefusal('setup.exe'), /^"setup\.exe" cannot be attached\. .* ZIP\.$/);
  assert.equal(lib.validateWorkTaskSubmission({ notes: 'done', files: [{ name: 'a.exe', size: 1 }] }), a.workAttachmentRefusal('a.exe'), 'asked once more before sending');
  assert.equal(a.workAttachmentMime('a.PNG'), 'image/png');
  assert.equal(a.workAttachmentMime('main.py'), 'application/octet-stream');

  const long = a.sanitizeWorkAttachmentFilename(`${'x'.repeat(300)}.pdf`);
  assert.ok(long.length === 120 && long.endsWith('.pdf'), 'a long name keeps its ending, or the server refuses it');
  assert.equal(a.sanitizeWorkAttachmentFilename('কাজ.pdf'), '.pdf');
  assert.equal(a.sanitizeWorkAttachmentFilename('../../a b.pdf'), '.._.._a_b.pdf');
  assert.equal(a.sanitizeWorkAttachmentFilename(''), 'attachment');

  // The name is the member's word, the ending is what was stored.
  assert.equal(a.workAttachmentDownloadName('u/t/_.pdf', 'মাসের রিপোর্ট.pdf'), 'মাসের রিপোর্ট.pdf');
  assert.equal(a.workAttachmentDownloadName('u/t/report.pdf', 'report.exe'), 'report.pdf');
  assert.equal(a.workAttachmentDownloadName('u/t/report.txt', 'run'), 'run.txt');
  assert.equal(a.workAttachmentDownloadName('u/t/attachment', 'a.exe'), 'a.txt');

  const sql = fs.readFileSync('supabase/migrations/20270103120000_work_attachment_types.sql', 'utf8');
  assert.ok(fs.readFileSync('supabase/schema.sql', 'utf8').includes(sql.trim()), 'schema.sql holds the migration');
  assert.deepEqual(sql.match(/\\\.\(([\w|]+)\)\$'/)[1].split('|').sort(), Object.keys(a.WORK_ATTACHMENT_TYPES).sort(), 'the page and the database take the same files');
  assert.deepEqual([...sql.slice(sql.indexOf('ARRAY['), sql.indexOf('] WHERE')).matchAll(/'([^']+)'/g)].map((m) => m[1]).sort(), [...new Set(Object.values(a.WORK_ATTACHMENT_TYPES))].sort());
  const service = fs.readFileSync('src/features/workspace/workSection.service.ts', 'utf8');
  assert.match(service, /file\.slice\(0, file\.size, workAttachmentMime\(file\.name\)\)/, 'the storage client ignores contentType for a file');
  assert.match(service, /download: workAttachmentDownloadName\(storagePath, name\)/);
}

export async function runWorkSectionChecks(tempRoot) {
  const lib = await load(tempRoot, 'src/lib/workspaceWork.ts', 'workLib');
  const model = await load(tempRoot, 'src/features/workspace/workSection.model.ts', 'workSectionModel');
  await attachmentChecks(tempRoot, lib);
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
