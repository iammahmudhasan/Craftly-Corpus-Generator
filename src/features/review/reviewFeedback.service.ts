import { supabase } from '../../lib/supabase';
import { fail } from './review.service';
import type { CaseFeedback } from './reviewFeedback.types';

/** My reviewed cases with their final outcome (reviewers stay anonymous). */
export async function fetchMyCaseFeedback(limit = 100): Promise<CaseFeedback[]> {
  const { data, error } = await supabase.rpc('my_case_feedback', { p_limit: limit });
  if (error) fail(error.message);
  return ((data ?? []) as CaseFeedback[]).map((f) => ({
    ...f,
    final_overall: f.final_overall == null ? null : Number(f.final_overall),
    error_tags: f.error_tags ?? [],
    notes: f.notes ?? [],
    highlights: f.highlights ?? [],
  }));
}

/** Marks one case (or, with no arguments, all my feedback) as read. */
export async function acknowledgeCaseFeedback(uploadId?: string, caseId?: string): Promise<number> {
  const { data, error } = await supabase.rpc('acknowledge_case_feedback', {
    p_upload_id: uploadId ?? null,
    p_case_id: caseId ?? null,
  });
  if (error) fail(error.message);
  return Number(data ?? 0);
}
