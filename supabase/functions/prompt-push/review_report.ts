/** Weekly review report: the numbers from get_review_weekly_report() and the push text built from them. */
export interface ReviewWeeklyReport {
  reviews_week: number;
  reviews_prev_week: number;
  reviewers_week: number;
  contributors: number;
  calibrated: number;
  newly_calibrated: number;
  calibrated_share: number;
  reviews_needed: number;
  tasks_reviewed_week: number;
  tasks_waiting: number;
  disputes_open: number;
}

const FIELDS: readonly (keyof ReviewWeeklyReport)[] = [
  'reviews_week', 'reviews_prev_week', 'reviewers_week', 'contributors', 'calibrated', 'newly_calibrated',
  'calibrated_share', 'reviews_needed', 'tasks_reviewed_week', 'tasks_waiting', 'disputes_open',
];

/** Reads the RPC result; missing or non-numeric fields count as 0. */
export function parseReviewReport(raw: unknown): ReviewWeeklyReport {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = {} as ReviewWeeklyReport;
  for (const f of FIELDS) {
    const n = Number(src[f]);
    out[f] = Number.isFinite(n) && n > 0 ? n : 0;
  }
  return out;
}

const pct = (share: number) => `${Math.round(share * 100)}%`;

function trend(now: number, before: number): string {
  if (before === 0) return '';
  if (now > before) return ` (up from ${before} the week before)`;
  if (now < before) return ` (down from ${before} the week before)`;
  return ' (same as the week before)';
}

/** The notification: one line per topic, the tier line first because it sets training weights. */
export function buildReviewReportPayload(r: ReviewWeeklyReport) {
  const lines: string[] = [];
  lines.push(
    r.reviews_week > 0
      ? `• Cases reviewed this week: ${r.reviews_week}${trend(r.reviews_week, r.reviews_prev_week)}`
      : '• No case was reviewed this week'
  );
  if (r.contributors > 0) {
    const fresh = r.newly_calibrated > 0 ? `, ${r.newly_calibrated} new this week` : '';
    lines.push(`• Tiers set for ${r.calibrated}/${r.contributors} contributors (${pct(r.calibrated_share)} of the data)${fresh}`);
    if (r.reviews_needed > 0) lines.push(`• Reviews still needed to set every tier: ${r.reviews_needed}`);
  }
  if (r.tasks_reviewed_week > 0 || r.tasks_waiting > 0) {
    lines.push(`• Coding tasks: ${r.tasks_reviewed_week} reviewed this week, ${r.tasks_waiting} waiting`);
  }
  if (r.disputes_open > 0) lines.push(`• Disputes waiting for a decision: ${r.disputes_open}`);
  return { title: 'Craftly: weekly review report', body: lines.join('\n'), tag: 'craftly-review-week', url: '/#review' };
}
