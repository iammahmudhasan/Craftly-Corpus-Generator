import { supabase } from '../../lib/supabase';
import { fail } from './review.service';
import type { ReviewPriorityRow } from './reviewPriority.types';

/** The review plan from the database (admin only, no contributor names). */
export async function fetchReviewPriorityPlan(): Promise<ReviewPriorityRow[]> {
  const { data, error } = await supabase.rpc('review_priority_plan');
  if (error) fail(error.message);
  return ((data ?? []) as ReviewPriorityRow[]).map((r) => ({
    ...r,
    share_of_r12: Number(r.share_of_r12),
    archives: Number(r.archives),
    r12_archives: Number(r.r12_archives),
    reviewed: Number(r.reviewed),
    in_progress: Number(r.in_progress),
    needed: Number(r.needed),
  }));
}
