import { r2Configured, r2Head } from '../_shared/r2_store.ts';
import { sendPushToAll, type VapidConfig } from './push.ts';
import { applyOutcomes, loadSubscriptionsForUsers, type Admin } from './subscriptions.ts';
import {
  backupCheck,
  backupDatesToTry,
  backupKey,
  buildAlertPayload,
  decideAlert,
  fingerprint,
  overallStatus,
  type AlertState,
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

/** Hourly watchdog: gathers checks, stores the report, and pushes to admin devices on change. */
export async function handleHealth(admin: Admin, vapid: VapidConfig, nowMs = Date.now()) {
  const nowIso = new Date(nowMs).toISOString();
  const { data: report, error } = await admin.rpc('get_ops_health_report');
  const dbChecks: HealthCheck[] = error
    ? [{ id: 'health_report', status: 'fail', detail: { error: error.message } }]
    : ((report?.checks ?? []) as HealthCheck[]);
  const checks = [...dbChecks, await checkBackup(nowMs)];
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
    const outcomes = await sendPushToAll(subs, buildAlertPayload(kind, checks), vapid);
    const counts = await applyOutcomes(admin, subs, outcomes);
    alert = { kind, devices: subs.length, ...counts };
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
