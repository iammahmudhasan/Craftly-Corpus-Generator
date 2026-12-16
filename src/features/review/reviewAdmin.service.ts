import { supabase } from '../../lib/supabase';
import { fail } from './review.service';
import type { CaseReviewRow, ContributorReviewStat, ReviewVerdict } from './review.types';
import type { ArchiveReviewFlag, DisputedCase, GoldCase, ReviewQualitySummary } from './reviewAdmin.types';

const num = (v: unknown): number | null => (v == null ? null : Number(v));

export async function fetchContributorReviewStats(): Promise<ContributorReviewStat[]> {
  const { data, error } = await supabase.rpc('contributor_review_stats');
  if (error) fail(error.message);
  return ((data ?? []) as ContributorReviewStat[]).map((r) => ({
    ...r,
    avg_overall: num(r.avg_overall),
    sample_rate: Number(r.sample_rate),
  }));
}

export async function fetchRecentCaseReviews(limit = 25): Promise<CaseReviewRow[]> {
  const { data, error } = await supabase
    .from('case_reviews')
    .select('id, upload_id, corpus_seq, case_id, task, author_id, reviewer_id, overall, verdict, notes, error_tags, assignment_kind, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) fail(error.message);
  return ((data ?? []) as CaseReviewRow[]).map((r) => ({ ...r, overall: Number(r.overall), error_tags: r.error_tags ?? [] }));
}

export async function fetchReviewQualitySummary(): Promise<ReviewQualitySummary> {
  const { data, error } = await supabase.rpc('review_quality_summary');
  if (error) fail(error.message);
  const s = (data ?? {}) as ReviewQualitySummary;
  return {
    ...s,
    observed_agreement: num(s.observed_agreement),
    kappa: num(s.kappa),
    mean_abs_overall_diff: num(s.mean_abs_overall_diff),
    reviewers: (s.reviewers ?? []).map((r) => ({
      ...r,
      median_seconds: num(r.median_seconds),
      pair_agreement: num(r.pair_agreement),
    })),
  };
}

export async function fetchDisputedCases(): Promise<DisputedCase[]> {
  const { data, error } = await supabase.rpc('list_disputed_cases');
  if (error) fail(error.message);
  return ((data ?? []) as DisputedCase[]).map((d) => ({
    ...d,
    reviews: (d.reviews ?? []).map((r) => ({ ...r, overall: Number(r.overall) })),
  }));
}

export async function adjudicateCase(input: {
  uploadId: string;
  caseId: string;
  verdict: ReviewVerdict;
  overall: number;
  notes: string;
}): Promise<void> {
  const { error } = await supabase.rpc('adjudicate_case', {
    p_upload_id: input.uploadId,
    p_case_id: input.caseId,
    p_verdict: input.verdict,
    p_overall: input.overall,
    p_notes: input.notes.trim(),
  });
  if (error) fail(error.message);
}

export async function fetchGoldCases(): Promise<GoldCase[]> {
  const { data, error } = await supabase.rpc('list_gold_cases');
  if (error) fail(error.message);
  return ((data ?? []) as GoldCase[]).map((g) => ({ ...g, expected_overall: num(g.expected_overall) }));
}

/** Turns a submitted review into a gold case; its verdict and tags become the expected answer. */
export async function makeGoldCase(reviewId: string, note: string): Promise<void> {
  const { error } = await supabase.rpc('make_gold_case', { p_review_id: reviewId, p_note: note.trim() || null });
  if (error) fail(error.message);
}

export async function setGoldCaseActive(goldId: string, active: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_gold_case_active', { p_gold_id: goldId, p_active: active });
  if (error) fail(error.message);
}

export async function fetchArchiveReviewFlags(): Promise<ArchiveReviewFlag[]> {
  const { data, error } = await supabase.rpc('archive_review_flags');
  if (error) fail(error.message);
  return ((data ?? []) as ArchiveReviewFlag[]).map((f) => ({
    ...f,
    defect_rate: Number(f.defect_rate),
    avg_overall: num(f.avg_overall),
  }));
}
