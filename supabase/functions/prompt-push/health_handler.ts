import { r2Configured, r2Head } from '../_shared/r2_store.ts';
import { sendPushToAll, type VapidConfig } from './push.ts';
import { recordInbox } from './inbox.ts';
import { applyOutcomes, loadSubscriptionsForUsers, type Admin } from './subscriptions.ts';
import {
  backupCheck,
  backupDatesToTry,
  backupKey,
  buildAlertPayload,
  decideAlert,
  edgeBootCheck,
  fingerprint,
  overallStatus,
  PROBED_FUNCTIONS,
  probeIsDown,
  secondStepCheck,
  type AlertState,
  type BootProbe,
  type HealthCheck,
} from './health.ts';

async function checkBackup(nowMs: number): Promise<HealthCheck> {
  const dates = backupDatesToTry(nowMs);
  if (!r2Configured()) return backupCheck(dates[dates.length - 1], null, 'r2_not_configured');
  let last: HealthCheck | null = null;
  for (const date of dates) {
    try {
      last = backupCheck(date, await r2Head(backupKey(date)));
    } catch (err) {
      last = backupCheck(date, null, err instanceof Error ? err.message : 'r2_head_failed');
    }
    if (last.status === 'ok') return last;
  }
  return last as HealthCheck;
}

const PROBE_TIMEOUT_MS = 10_000;

async function probeOnce(baseUrl: string, fn: string): Promise<BootProbe> {
  try {
    const res = await fetch(`${baseUrl}/functions/v1/${fn}`, { method: 'OPTIONS', signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    await res.body?.cancel().catch(() => null);
    return { fn, status: res.status };
  } catch (err) {
    return { fn, status: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/** OPTIONS needs no auth and runs no handler code, but only answers if the function boots.
 * A failed probe is retried once so a single network blip does not alert. */
async function checkEdgeBoot(): Promise<HealthCheck> {
  const baseUrl = Deno.env.get('SUPABASE_URL');
  if (!baseUrl) return { id: 'edge_boot', status: 'warn', detail: { error: 'SUPABASE_URL is not set' } };
  const probes = await Promise.all(PROBED_FUNCTIONS.map(async (fn) => {
    const first = await probeOnce(baseUrl, fn);
    return probeIsDown(first) ? await probeOnce(baseUrl, fn) : first;
  }));
  return edgeBootCheck(probes);
}

/** Hourly watchdog: gathers checks, stores the report, and pushes to admin devices on change. */
export async function handleHealth(admin: Admin, vapid: VapidConfig, nowMs = Date.now()) {
  const nowIso = new Date(nowMs).toISOString();
  const { data: report, error } = await admin.rpc('get_ops_health_report');
  const dbChecks: HealthCheck[] = error
    ? [{ id: 'health_report', status: 'fail', detail: { error: error.message } }]
    : ((report?.checks ?? []) as HealthCheck[]);
  const [backup, edgeBoot, secondStep] = await Promise.all([checkBackup(nowMs), checkEdgeBoot(), admin.rpc('second_step_enforced')]);
  const checks = [...dbChecks, backup, edgeBoot, secondStepCheck(secondStep.error ? null : secondStep.data === true)];
  const status = overallStatus(checks);
  const current = fingerprint(checks);

  const { data: stateRow } = await admin
    .from('ops_health_state')
    .select('alert_fingerprint, last_alert_at')
    .eq('id', 'primary')
    .maybeSingle();
  const state: AlertState = stateRow ?? { alert_fingerprint: '', last_alert_at: null };
  const kind = decideAlert(state, current, nowMs);

  const patch: Record<string, unknown> = {
    last_checked_at: nowIso,
    last_status: status,
    last_report: { generated_at: nowIso, checks },
  };
  let alert: Record<string, unknown> = { kind };
  if (kind !== 'none') {
    const { data: ids, error: idsErr } = await admin.rpc('list_ops_alert_user_ids');
    const userIds = idsErr ? [] : ((ids ?? []) as unknown[]).map((r) => (typeof r === 'string' ? r : String((r as Record<string, unknown>).list_ops_alert_user_ids ?? '')));
    const subs = await loadSubscriptionsForUsers(admin, userIds.filter(Boolean));
    const payload = buildAlertPayload(kind, checks);
    // An alert no device took is retried every hour; the inbox keeps one copy a day.
    const inbox = await recordInbox(admin, userIds.filter(Boolean), { kind: 'ops_health', ...payload, dedupeHours: 24 });
    const outcomes = await sendPushToAll(subs, payload, vapid);
    const counts = await applyOutcomes(admin, subs, outcomes);
    alert = { kind, devices: subs.length, inbox, ...counts };
    // Without a device that took the alert, keep the old fingerprint so the next run retries.
    if (counts.sent > 0 || kind === 'recovered') {
      patch.alert_fingerprint = current;
      patch.last_alert_at = nowIso;
    }
    patch.last_alert_result = { at: nowIso, ...alert };
  }
  await admin.from('ops_health_state').update(patch).eq('id', 'primary');
  return { status, failing: current ? current.split(',') : [], alert, checks };
}
