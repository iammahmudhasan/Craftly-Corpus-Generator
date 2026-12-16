import type { ReviewErrorTag } from './review.types';
import type { CaseFeedback } from './reviewFeedback.types';

export interface FeedbackSummary {
  total: number;
  unread: number;
  approved: number;
  needsFix: number;
  rejected: number;
  underReview: number;
  avgOverall: number | null;
  /** Most frequent defect tags, most common first. */
  topTags: { tag: ReviewErrorTag; count: number }[];
}

/** Counts, unread items and the most common defects in a contributor's feedback. */
export function summariseFeedback(items: readonly CaseFeedback[]): FeedbackSummary {
  const tagCounts = new Map<ReviewErrorTag, number>();
  let sum = 0;
  let scored = 0;
  const s: FeedbackSummary = { total: items.length, unread: 0, approved: 0, needsFix: 0, rejected: 0, underReview: 0, avgOverall: null, topTags: [] };
  for (const f of items) {
    if (f.status === 'disputed') {
      s.underReview++;
      continue;
    }
    if (!f.acknowledged_at) s.unread++;
    if (f.final_verdict === 'approved') s.approved++;
    else if (f.final_verdict === 'needs_fix') s.needsFix++;
    else if (f.final_verdict === 'rejected') s.rejected++;
    if (f.final_overall != null) {
      sum += f.final_overall;
      scored++;
    }
    for (const t of f.error_tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  }
  s.avgOverall = scored ? Math.round((sum / scored) * 100) / 100 : null;
  s.topTags = [...tagCounts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, 3);
  return s;
}
