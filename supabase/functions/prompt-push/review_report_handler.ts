import { sendPushToAll, type VapidConfig } from './push.ts';
import { recordInbox } from './inbox.ts';
import { applyOutcomes, loadSubscriptionsForUsers, type Admin } from './subscriptions.ts';
import { buildReviewReportPayload, parseReviewReport } from './review_report.ts';

/** Weekly cron: claims this run, builds the report and pushes it to every admin device. */
export async function handleReviewReport(admin: Admin, vapid: VapidConfig) {
  const { data: claimed, error: claimErr } = await admin.rpc('claim_review_weekly_report');
  if (claimErr) throw new Error(claimErr.message);
  if (claimed !== true) return { kind: 'idle', reason: 'already_sent' };

  const { data, error } = await admin.rpc('get_review_weekly_report');
  if (error) throw new Error(error.message);
  const report = parseReviewReport(data);

  const { data: ids, error: idsErr } = await admin.rpc('list_ops_alert_user_ids');
  if (idsErr) throw new Error(idsErr.message);
  const userIds = ((ids ?? []) as unknown[])
    .map((r) => (typeof r === 'string' ? r : String((r as Record<string, unknown>).list_ops_alert_user_ids ?? '')))
    .filter(Boolean);
  const subs = await loadSubscriptionsForUsers(admin, userIds);
  const payload = buildReviewReportPayload(report);
  const inbox = await recordInbox(admin, userIds, { kind: 'review_report', ...payload });
  const outcomes = await sendPushToAll(subs, payload, vapid);
  const counts = await applyOutcomes(admin, subs, outcomes);
  const result = { kind: 'sent', at: new Date().toISOString(), devices: subs.length, inbox, ...counts, report };
  await admin.from('review_report_state').update({ last_result: result }).eq('id', 'primary');
  return result;
}
