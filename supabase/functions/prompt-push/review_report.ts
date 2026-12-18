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
  if (now > before) return ` (আগের সপ্তাহে ${before}, বেড়েছে)`;
  if (now < before) return ` (আগের সপ্তাহে ${before}, কমেছে)`;
  return ' (আগের সপ্তাহের সমান)';
}

/** The notification: one line per topic, the tier line first because it sets training weights. */
export function buildReviewReportPayload(r: ReviewWeeklyReport) {
  const lines: string[] = [];
  lines.push(
    r.reviews_week > 0
      ? `• এই সপ্তাহে ${r.reviews_week}টি কেস রিভিউ হয়েছে${trend(r.reviews_week, r.reviews_prev_week)}`
      : '• এই সপ্তাহে কোনো কেস রিভিউ হয়নি'
  );
  if (r.contributors > 0) {
    const fresh = r.newly_calibrated > 0 ? `, এই সপ্তাহে নতুন ${r.newly_calibrated}জন` : '';
    lines.push(`• টিয়ার ঠিক হয়েছে ${r.calibrated}/${r.contributors} জনের (${pct(r.calibrated_share)} ডেটা)${fresh}`);
    if (r.reviews_needed > 0) lines.push(`• সবার টিয়ার ঠিক করতে আরও ${r.reviews_needed}টি রিভিউ লাগবে`);
  }
  if (r.tasks_reviewed_week > 0 || r.tasks_waiting > 0) {
    lines.push(`• কোডিং টাস্ক: এই সপ্তাহে ${r.tasks_reviewed_week}টি রিভিউ, ${r.tasks_waiting}টি অপেক্ষায়`);
  }
  if (r.disputes_open > 0) lines.push(`• ${r.disputes_open}টি মতভেদ সিদ্ধান্তের অপেক্ষায়`);
  return { title: 'Craftly: সাপ্তাহিক রিভিউ রিপোর্ট', body: lines.join('\n'), tag: 'craftly-review-week', url: '/#review' };
}
