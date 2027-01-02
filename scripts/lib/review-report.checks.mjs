/**
 * Checks for the weekly review report: the push text (review_report.ts), the handler
 * against a fake database and push service (claims once, admin devices only), and the
 * SQL contract (service-role only, no names, Sunday schedule). Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');
const MIGRATION = 'supabase/migrations/20261218020000_review_weekly_report.sql';

const stubWebPush = {
  name: 'stub-web-push',
  setup(b) {
    b.onResolve({ filter: /^npm:web-push/ }, () => ({ path: 'web-push', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: 'export default { generateRequestDetails: (sub, body) => ({ endpoint: sub.endpoint, method: "POST", headers: {}, body: new TextEncoder().encode(body) }) };',
      loader: 'js',
    }));
  },
};

async function bundle(tempRoot, entry, name) {
  const outfile = path.join(tempRoot, name);
  await build({ entryPoints: [path.resolve(entry)], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'silent', plugins: [stubWebPush] });
  return import(pathToFileURL(outfile).href);
}

function fakeAdmin({ report, adminIds, subs }) {
  const db = { claimed: false, results: [] };
  const from = (table) => {
    let patch = null;
    let ids = [];
    const result = () => {
      if (patch && table === 'review_report_state') db.results.push(patch.last_result);
      if (table === 'push_subscriptions' && !patch) return { data: subs.filter((s) => ids.includes(s.user_id)), error: null };
      return { data: null, error: null };
    };
    const chain = {
      select: () => chain,
      update: (p) => ((patch = p), chain),
      delete: () => chain,
      eq: () => chain,
      in: (col, values) => (col === 'user_id' && (ids = values), chain),
      order: () => chain,
      limit: () => chain,
      then: (ok, bad) => Promise.resolve(result()).then(ok, bad),
    };
    return chain;
  };
  return {
    db,
    from,
    rpc: async (name) => {
      if (name === 'claim_review_weekly_report') {
        const first = !db.claimed;
        db.claimed = true;
        return { data: first, error: null };
      }
      if (name === 'get_review_weekly_report') return { data: report, error: null };
      if (name === 'list_ops_alert_user_ids') return { data: adminIds, error: null };
      return { data: null, error: { message: `unknown rpc ${name}` } };
    },
  };
}

export async function runReviewReportChecks(tempRoot) {
  const m = await bundle(tempRoot, 'supabase/functions/prompt-push/review_report.ts', 'reviewReport.mjs');

  const zero = m.parseReviewReport({ contributors: 12, reviews_needed: 120, tasks_waiting: 202, junk: 'x', disputes_open: -3 });
  assert.equal(zero.reviews_week, 0);
  assert.equal(zero.disputes_open, 0, 'negative or missing numbers read as 0');
  let p = m.buildReviewReportPayload(zero);
  assert.equal(p.tag, 'craftly-review-week');
  assert.equal(p.url, '/#review', 'the notification opens the Review page');
  assert.match(p.body, /No case was reviewed/);
  assert.match(p.body, /0\/12 contributors \(0% of the data\)/);
  assert.match(p.body, /still needed to set every tier: 120/);
  assert.match(p.body, /0 reviewed this week, 202 waiting/);
  assert.doesNotMatch(p.body, /Disputes/, 'no dispute line without open disputes');

  p = m.buildReviewReportPayload(m.parseReviewReport({
    reviews_week: 34, reviews_prev_week: 12, contributors: 12, calibrated: 3, newly_calibrated: 2,
    calibrated_share: 0.5052, reviews_needed: 90, tasks_reviewed_week: 10, tasks_waiting: 193, disputes_open: 2,
  }));
  assert.match(p.body, /reviewed this week: 34 \(up from 12 the week before\)/);
  assert.match(p.body, /3\/12 contributors \(51% of the data\), 2 new this week/);
  assert.match(p.body, /Disputes waiting for a decision: 2/);
  const allDone = m.buildReviewReportPayload(m.parseReviewReport({ reviews_week: 5, reviews_prev_week: 5, contributors: 2, calibrated: 2, calibrated_share: 1 }));
  assert.doesNotMatch(allDone.body, /still needed/, 'no "reviews to go" line once every tier is set');
  assert.match(allDone.body, /same as the week before/);

  // Handler: claims once, sends only to admin devices, records the result.
  const realFetch = globalThis.fetch;
  const pushed = [];
  globalThis.fetch = async (url, init) => {
    pushed.push({ url: String(url), body: JSON.parse(new TextDecoder().decode(init.body)) });
    return new Response(null, { status: 201 });
  };
  try {
    const h = await bundle(tempRoot, 'supabase/functions/prompt-push/review_report_handler.ts', 'reviewReportHandler.mjs');
    const admin = fakeAdmin({
      report: { reviews_week: 3, contributors: 12, reviews_needed: 117 },
      adminIds: ['admin-1'],
      subs: [
        { id: 's1', user_id: 'admin-1', endpoint: 'https://fcm.googleapis.com/fcm/send/a', p256dh: 'k', auth: 'a', failure_count: 0 },
        { id: 's2', user_id: 'member-9', endpoint: 'https://fcm.googleapis.com/fcm/send/member', p256dh: 'k', auth: 'a', failure_count: 0 },
      ],
    });
    const vapid = { subject: 'mailto:ops@example.invalid', publicKey: 'p', privateKey: 'q' };
    const r = await h.handleReviewReport(admin, vapid);
    assert.equal(r.kind, 'sent');
    assert.deepEqual(pushed.map((x) => x.url), ['https://fcm.googleapis.com/fcm/send/a'], 'only admin devices get the report');
    assert.equal(pushed[0].body.title, 'Craftly: weekly review report');
    assert.equal(admin.db.results.length, 1);
    const again = await h.handleReviewReport(admin, vapid);
    assert.equal(again.kind, 'idle', 'a second call in the same run sends nothing');
    assert.equal(pushed.length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }

  // SQL contract.
  const sql = read(MIGRATION);
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql must contain the review_weekly_report migration verbatim');
  assert.match(sql, /ALTER TABLE public\.review_report_state ENABLE ROW LEVEL SECURITY;/);
  for (const fn of ['get_review_weekly_report()', 'claim_review_weekly_report()', 'schedule_review_weekly_report(TEXT)']) {
    const esc = fn.replace(/[()]/g, '\\$&');
    assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION public\\.${esc} FROM PUBLIC, anon, authenticated;`), `${fn} is closed to users`);
    assert.match(sql, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${esc} TO service_role;`));
  }
  const report = sql.slice(sql.indexOf('FUNCTION public.get_review_weekly_report()'), sql.indexOf('FUNCTION public.claim_review_weekly_report()'));
  assert.doesNotMatch(report, /full_name|email|display_name|'user_id'|'author_id'/, 'the report carries counts only');
  assert.match(sql, /interval '12 hours'/, 'a doubled cron call sends one report');
  assert.match(sql, /'review-weekly-report',\s*'13 3 \* \* 0'/, 'Sunday 09:13 in Dhaka');
  assert.match(sql, /"action":"review_report"/);
  assert.match(read('supabase/functions/prompt-push/index.ts'), /action === 'review_report'(?: \|\| action === '\w+')*\) && req\.method === 'POST'/, 'the action needs the dispatch secret');
}
