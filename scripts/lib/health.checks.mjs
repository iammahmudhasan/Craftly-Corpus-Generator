/**
 * Checks for the ops health watchdog: pure alert rules (health.ts), the
 * handler against a fake database, R2 and push service, and the SQL contract.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

// web-push is an npm: import in Deno; tests replace it with a stub that posts plainly.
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

/** Minimal supabase-js stand-in: records writes, serves canned reads. */
function fakeAdmin({ dbChecks, adminIds, subs }) {
  const db = { state: { alert_fingerprint: '', last_alert_at: null }, updates: [], deleted: [] };
  const query = (table) => {
    const q = { table, op: 'select', filters: [], patch: null };
    const result = () => {
      if (q.op === 'update') {
        if (table === 'ops_health_state') Object.assign(db.state, q.patch);
        db.updates.push({ table, patch: q.patch });
        return { data: null, error: null };
      }
      if (q.op === 'delete') {
        const ids = q.filters.flatMap((f) => f.values ?? []);
        db.deleted.push(...ids);
        if (table === 'push_subscriptions') subs.splice(0, subs.length, ...subs.filter((s) => !ids.includes(s.id)));
        return { data: null, error: null };
      }
      if (table === 'ops_health_state') return { data: { ...db.state }, error: null };
      if (table === 'push_subscriptions') {
        const ids = q.filters.find((f) => f.col === 'user_id')?.values ?? [];
        return { data: subs.filter((s) => ids.includes(s.user_id)), error: null };
      }
      return { data: [], error: null };
    };
    const chain = {
      select: () => chain,
      update: (patch) => ((q.op = 'update'), (q.patch = patch), chain),
      delete: () => ((q.op = 'delete'), chain),
      eq: (col, value) => (q.filters.push({ col, values: [value] }), chain),
      in: (col, values) => (q.filters.push({ col, values }), chain),
      order: () => chain,
      limit: () => chain,
      maybeSingle: () => Promise.resolve(result()),
      then: (ok, bad) => Promise.resolve(result()).then(ok, bad),
    };
    return chain;
  };
  return {
    db,
    from: query,
    rpc: async (name) => {
      if (name === 'get_ops_health_report') return { data: { checks: dbChecks() }, error: null };
      if (name === 'list_ops_alert_user_ids') return { data: adminIds, error: null };
      if (name === 'second_step_enforced') return { data: db.secondStep ?? true, error: null };
      return { data: null, error: { message: `unknown rpc ${name}` } };
    },
  };
}

export async function runHealthChecks(tempRoot) {
  const h = await bundle(tempRoot, 'supabase/functions/prompt-push/health.ts', 'opsHealth.mjs');
  const at = (iso) => Date.parse(iso);

  // A backup every third night, often started some hours late: four days old is fine until noon UTC, three after it.
  assert.deepEqual(h.backupDatesToTry(at('2027-01-05T11:59:00Z')), ['2027-01-05', '2027-01-04', '2027-01-03', '2027-01-02', '2027-01-01']);
  assert.deepEqual(h.backupDatesToTry(at('2027-01-05T12:00:00Z')), ['2027-01-05', '2027-01-04', '2027-01-03', '2027-01-02']);
  const cron = read('.github/workflows/db-backup.yml').match(/cron: '41 20 \*\/(\d+) \* \* *'/);
  assert.equal(Number(cron?.[1]), h.BACKUP_EVERY_DAYS, 'the watchdog waits as long as the workflow does');
  // Every hour of two years: no alarm while every run succeeds (on time, or up to six hours late), and one after a lost run.
  const hour = 3_600_000;
  const due = [];
  for (let t = at('2027-01-01T20:41:00Z'); t < at('2029-01-01T00:00:00Z'); t += 24 * hour) if ((new Date(t).getUTCDate() - 1) % h.BACKUP_EVERY_DAYS === 0) due.push(t);
  const fileDate = (t) => new Date(t).toISOString().slice(0, 10);
  const alarm = (done, now) => !h.backupDatesToTry(now).some((d) => done.some((t) => t <= now && fileDate(t) === d));
  const done = due.map((t, i) => t + (i * 7 % 13) * 0.5 * hour);
  for (let now = done[0] + hour; now < due[due.length - 1]; now += hour) {
    assert.equal(alarm(done.filter((t) => t > now - 8 * 24 * hour), now), false, `no false alarm at ${new Date(now).toISOString()}`);
  }
  assert.equal(alarm([due[0]], due[1] + 16 * hour), true, 'a lost run is reported by the next noon UTC');
  assert.equal(h.backupKey('2026-12-18'), 'db-backups/daily/craftly-2026-12-18.dump.gpg');
  assert.equal(read('scripts/db-backup.sh').includes('DAILY_KEY="$PREFIX/daily/craftly-$STAMP.dump.gpg"'), true, 'watchdog key matches the backup script');
  assert.equal(h.backupCheck('2026-12-18', { exists: true, size: 5e6 }).status, 'ok');
  assert.equal(h.backupCheck('2026-12-18', { exists: false, size: null }).status, 'fail');
  assert.equal(h.backupCheck('2026-12-18', { exists: true, size: 10 }).status, 'fail');
  assert.equal(h.backupCheck('2026-12-18', null, 'boom').status, 'warn');

  const ok = [{ id: 'a', status: 'ok' }, { id: 'b', status: 'ok' }];
  const bad = [{ id: 'b', status: 'fail' }, { id: 'a', status: 'warn' }];
  assert.equal(h.overallStatus(ok), 'ok');
  assert.equal(h.overallStatus(bad), 'fail');
  assert.equal(h.fingerprint(ok), '');
  assert.equal(h.fingerprint(bad), 'a:warn,b:fail', 'order-independent');
  const t0 = at('2026-12-18T10:00:00Z');
  assert.equal(h.decideAlert({ alert_fingerprint: '', last_alert_at: null }, '', t0), 'none');
  assert.equal(h.decideAlert({ alert_fingerprint: '', last_alert_at: null }, 'x:fail', t0), 'problem');
  assert.equal(h.decideAlert({ alert_fingerprint: 'x:fail', last_alert_at: '2026-12-18T09:00:00Z' }, 'x:fail', t0), 'none');
  assert.equal(h.decideAlert({ alert_fingerprint: 'x:fail', last_alert_at: '2026-12-17T21:59:00Z' }, 'x:fail', t0), 'reminder');
  assert.equal(h.decideAlert({ alert_fingerprint: 'x:fail', last_alert_at: t0 }, 'y:warn', t0), 'problem');
  assert.equal(h.decideAlert({ alert_fingerprint: 'x:fail', last_alert_at: null }, '', t0), 'recovered');
  const p = h.buildAlertPayload('problem', [{ id: 'archives_missing', status: 'fail' }, { id: 'db_size', status: 'ok' }]);
  assert.match(p.title, /problem.*1 check$/);
  assert.equal(p.body.includes(h.checkLabel('archives_missing')), true);
  assert.equal(p.body.includes(h.checkLabel('db_size')), false, 'healthy checks are not listed');
  assert.match(h.buildAlertPayload('reminder', bad).title, /still there/);
  const bulk = h.buildAlertPayload('problem', [{ id: 'bulk_downloads', status: 'warn', detail: { summary: 'Rahim: 350' } }]);
  assert.equal(bulk.body, `• ${h.checkLabel('bulk_downloads')}: Rahim: 350`, 'the alert says who downloaded how much');
  assert.notEqual(h.checkLabel('bulk_downloads'), 'bulk_downloads');

  // Handler against fakes: R2 HEAD, push service, database.
  const realFetch = globalThis.fetch;
  let backupExists = true;
  const pushed = [];
  globalThis.Deno = { env: { get: (n) => ({ R2_ACCOUNT_ID: 'c'.repeat(32), R2_ACCESS_KEY_ID: 'AKID', R2_SECRET_ACCESS_KEY: 'SECRET', R2_BUCKET: 'craftly-corpus-archives', SUPABASE_URL: 'https://proj.example' })[n] } };
  const bootStatus = { 'corpus-upload': [204], 'corpus-api': [204], 'corpus-cli': [204], mcp: [204] };
  const probed = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof URL ? input : input.url ?? input);
    if (url.includes('.r2.cloudflarestorage.com/')) {
      assert.equal(init.method, 'HEAD');
      return backupExists ? new Response(null, { status: 200, headers: { 'content-length': '4000000' } }) : new Response(null, { status: 404 });
    }
    if (url.startsWith('https://proj.example/functions/v1/')) {
      assert.equal(init.method, 'OPTIONS', 'boot probe uses OPTIONS');
      const fn = url.split('/').pop();
      probed.push(fn);
      const queue = bootStatus[fn];
      const status = queue.length > 1 ? queue.shift() : queue[0];
      if (status === 'net') throw new Error('connection reset');
      return new Response(null, { status });
    }
    if (url.startsWith('https://fcm.googleapis.com/fcm/send/')) {
      pushed.push({ url, body: JSON.parse(new TextDecoder().decode(init.body)) });
      return new Response(null, { status: url.endsWith('/gone') ? 410 : 201 });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    const handler = await bundle(tempRoot, 'supabase/functions/prompt-push/health_handler.ts', 'opsHealthHandler.mjs');
    let dbChecks = [{ id: 'cron_failed', status: 'ok', detail: {} }];
    const admin = fakeAdmin({
      dbChecks: () => dbChecks,
      adminIds: ['admin-1'],
      subs: [
        { id: 's1', user_id: 'admin-1', endpoint: 'https://fcm.googleapis.com/fcm/send/a', p256dh: 'k', auth: 'a', failure_count: 0 },
        { id: 's2', user_id: 'admin-1', endpoint: 'https://fcm.googleapis.com/fcm/send/gone', p256dh: 'k', auth: 'a', failure_count: 0 },
        { id: 's3', user_id: 'member-9', endpoint: 'https://fcm.googleapis.com/fcm/send/member', p256dh: 'k', auth: 'a', failure_count: 0 },
      ],
    });
    const vapid = { subject: 'mailto:ops@example.invalid', publicKey: 'p', privateKey: 'q' };
    const night = at('2026-12-18T23:30:00Z');

    let r = await handler.handleHealth(admin, vapid, night);
    assert.equal(r.status, 'ok');
    assert.equal(r.alert.kind, 'none');
    assert.equal(pushed.length, 0, 'healthy: no notification');
    assert.equal(admin.db.state.last_status, 'ok');

    dbChecks = [{ id: 'cron_failed', status: 'fail', detail: { 'r2-archive-offload': 2 } }];
    r = await handler.handleHealth(admin, vapid, night + 60_000);
    assert.equal(r.alert.kind, 'problem');
    assert.deepEqual(pushed.map((x) => x.url).sort(), ['https://fcm.googleapis.com/fcm/send/a', 'https://fcm.googleapis.com/fcm/send/gone'], 'only admin devices are alerted');
    assert.equal(admin.db.deleted.includes('s2'), true, 'gone endpoints are removed');
    assert.equal(admin.db.state.alert_fingerprint, 'cron_failed:fail');
    assert.equal(pushed[0].body.tag, 'craftly-ops');

    pushed.length = 0;
    r = await handler.handleHealth(admin, vapid, night + 3_600_000);
    assert.equal(r.alert.kind, 'none', 'same problem within 12 h: no repeat');
    assert.equal(pushed.length, 0);

    backupExists = false;
    r = await handler.handleHealth(admin, vapid, night + 7_200_000);
    assert.equal(r.alert.kind, 'problem', 'a new failing check alerts again');
    assert.equal(r.failing.includes('backup_fresh:fail'), true);

    backupExists = true;
    dbChecks = [{ id: 'cron_failed', status: 'ok', detail: {} }];
    pushed.length = 0;
    r = await handler.handleHealth(admin, vapid, night + 10_800_000);
    assert.equal(r.alert.kind, 'recovered');
    assert.equal(pushed.length, 1);
    assert.equal(admin.db.state.alert_fingerprint, '');

    // Boot probe: all three functions probed; a blip is retried; a down function alerts.
    assert.deepEqual([...new Set(probed)].sort(), ['corpus-api', 'corpus-cli', 'corpus-upload', 'mcp']);
    assert.equal(r.checks.find((c) => c.id === 'edge_boot').status, 'ok');
    bootStatus['corpus-cli'] = ['net', 204];
    r = await handler.handleHealth(admin, vapid, night + 11_000_000);
    assert.equal(r.checks.find((c) => c.id === 'edge_boot').status, 'ok', 'one failed probe is retried');
    bootStatus['corpus-upload'] = [503];
    pushed.length = 0;
    r = await handler.handleHealth(admin, vapid, night + 12_000_000);
    const boot = r.checks.find((c) => c.id === 'edge_boot');
    assert.equal(boot.status, 'fail');
    assert.deepEqual(boot.detail.down.map((p) => [p.fn, p.status]), [['corpus-upload', 503]]);
    assert.equal(r.alert.kind, 'problem');
    assert.equal(pushed[0].body.body.includes(h.checkLabel('edge_boot')), true, 'the alert names the check');
    assert.deepEqual([true, false, null].map((v) => h.secondStepCheck(v).status), ['ok', 'fail', 'warn'], 'a database without the check in front of it is an alert');
    assert.ok(h.checkLabel('second_step').includes('second sign-in step'));
    bootStatus['corpus-upload'] = [204];
    r = await handler.handleHealth(admin, vapid, night + 13_000_000);
    assert.equal(r.alert.kind, 'recovered');

    // No device takes the alert: the fingerprint is kept so the next run retries.
    const lonely = fakeAdmin({ dbChecks: () => [{ id: 'db_size', status: 'warn', detail: {} }], adminIds: ['admin-1'], subs: [] });
    r = await handler.handleHealth(lonely, vapid, night);
    assert.equal(r.alert.kind, 'problem');
    assert.equal(lonely.db.state.alert_fingerprint, '', 'not marked as alerted');
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.Deno;
  }

  // SQL contract.
  const sql = read('supabase/migrations/20261218004000_ops_health_watchdog.sql');
  assert.equal(read('supabase/schema.sql').includes(sql.trim()), true, 'schema.sql must contain the ops_health_watchdog migration verbatim');
  const code = sql.replace(/^\s*--.*$/gm, '');
  for (const id of ['cron_failed', 'cron_silent', 'job_http_errors', 'archives_missing', 'index_status', 'db_size', 'upload_system_errors', 'staged_needs_attention']) {
    assert.match(code, new RegExp(`'id', '${id}'`), `report has check ${id}`);
    assert.equal(h.checkLabel(id) !== id, true, `check ${id} has a notification label`);
  }
  assert.match(code, /ALTER TABLE public\.ops_health_state ENABLE ROW LEVEL SECURITY;/);
  assert.equal(/TO (anon|authenticated)\b/.test(code), false, 'watchdog SQL is service-only');
  assert.match(code, /'7 \* \* \* \*'/);
  assert.match(code, /name = 'prompt_push_dispatch_secret'/);
  assert.equal((code.match(/SET search_path = ''/g) || []).length, 3);
  const idx = read('supabase/functions/prompt-push/index.ts');
  assert.match(idx, /action === 'dispatch' \|\| action === 'health'/);
  assert.match(idx, /verify_prompt_push_dispatch_secret/);

  // File storage check (ops_health_storage_check): replaces the report with all nine checks.
  const st = read('supabase/migrations/20261218009000_ops_health_storage_check.sql');
  assert.equal(read('supabase/schema.sql').includes(st.trim()), true, 'schema.sql must contain the ops_health_storage_check migration verbatim');
  const stCode = st.replace(/^\s*--.*$/gm, '');
  for (const id of ['cron_failed', 'cron_silent', 'job_http_errors', 'archives_missing', 'index_status', 'db_size', 'upload_system_errors', 'staged_needs_attention', 'storage_size']) {
    assert.match(stCode, new RegExp(`'id', '${id}'`), `updated report keeps check ${id}`);
  }
  assert.equal(h.checkLabel('storage_size') !== 'storage_size', true, 'storage_size has a notification label');
  assert.match(stCode, /FROM storage\.objects o;/);
  assert.match(stCode, /v_storage_bytes > 900 \* 1024 \* 1024 THEN 'fail'\s+WHEN v_storage_bytes > 700 \* 1024 \* 1024 THEN 'warn'/);
  assert.match(stCode, /SET search_path = ''/);
  assert.match(stCode, /REVOKE ALL ON FUNCTION public\.get_ops_health_report\(\) FROM PUBLIC, anon, authenticated;/);
  assert.equal(/TO (anon|authenticated)\b/.test(stCode), false, 'storage check SQL is service-only');

  // Daily and weekly jobs (review-weekly-report) are not "silent" two hours after they ran.
  const wk = read('supabase/migrations/20261220010000_ops_health_weekly_jobs.sql');
  assert.equal(read('supabase/schema.sql').includes(wk.trim()), true, 'schema.sql must contain the ops_health_weekly_jobs migration verbatim');
  const wkCode = wk.replace(/^\s*--.*$/gm, '');
  for (const id of ['cron_failed', 'cron_silent', 'job_http_errors', 'archives_missing', 'index_status', 'db_size', 'upload_system_errors', 'staged_needs_attention', 'storage_size', 'edge_errors', 'bulk_downloads']) {
    assert.match(wkCode, new RegExp(`'id', '${id}'`), `weekly-jobs report keeps check ${id}`);
  }
  assert.match(wkCode, /split_part\(trim\(j\.schedule\), ' ', 2\) ~ '\^\\\*\(\/\[0-9\]\+\)\?\$' THEN interval '2 hours'\s+ELSE interval '8 days'/);
  assert.match(wkCode, /SET search_path = ''/);
  assert.match(wkCode, /REVOKE ALL ON FUNCTION public\.get_ops_health_report\(\) FROM PUBLIC, anon, authenticated;/);
  assert.equal(/TO (anon|authenticated)\b/.test(wkCode), false, 'weekly-jobs SQL is service-only');

  // 22 Dec: a pg_cron startup timeout the job recovered from is no failure, and the
  // server re-screen applies the rules in force when the upload was made.
  const rulesSql = read('supabase/migrations/20261222010000_screen_rules_at_upload_time.sql');
  assert.match(rulesSql, /ILIKE 'job startup timeout%'\s+AND EXISTS \(\s+SELECT 1 FROM cron\.job_run_details l\s+WHERE l\.jobid = d\.jobid AND l\.start_time > d\.start_time AND l\.status = 'succeeded'/);
  assert.match(rulesSql, /original_filename TEXT, batch_id UUID, corpus_seq INTEGER, created_at TIMESTAMPTZ/);
  assert.match(rulesSql, /GRANT EXECUTE ON FUNCTION public\.get_ops_health_report\(\) TO service_role;/);
  assert.equal(/TO (anon|authenticated)\b/.test(rulesSql), false, 'screen-rules SQL is service-only');
  const screen = read('supabase/functions/corpus-upload/server_screen.ts');
  assert.match(screen, /screenR12Archive\(bytes, SCREEN_MAX_BYTES, Number\.isFinite\(madeAt\) \? \{ rulesAt: madeAt \} : undefined\)/);
  const worker = read('supabase/functions/corpus-upload/r12_worker.ts');
  assert.match(worker, /intakeContract, options\?\.rulesAt \?\? Date\.now\(\)\)/);
  assert.match(worker, /trackCaseReplay\(replay, cid, task, c, exhibitTexts, options\?\.rulesAt \?\? Date\.now\(\)\)/);
  for (const g of ['src/features/r12/r12.grounding.ts', 'supabase/functions/corpus-upload/r12_grounding.ts']) {
    assert.match(read(g), /validateTextHygiene\(cid, c, exhibitTexts, rulesAt\)/, g);
    assert.match(read(g), /validateNoteFields\(cid, c, exhibitTexts, rulesAt\)/, g);
  }
}
