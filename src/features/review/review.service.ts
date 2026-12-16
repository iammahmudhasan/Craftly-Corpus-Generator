import { BUCKET_NAME, supabase } from '../../lib/supabase';
import { extractNormalizedZipEntries } from '../../lib/zipContentInspect';
import { describeReviewError, parseArchiveCases } from './review.model';
import type {
  CaseReviewRow,
  ContributorReviewStat,
  ReviewArchive,
  ReviewCase,
  ReviewScores,
  ReviewVerdict,
} from './review.types';

const fail = (message: string): never => {
  throw new Error(describeReviewError(message));
};

/** Next archive to review (server picks by contributor sample rate; never your own). */
export async function fetchNextReviewArchive(skip: string[]): Promise<ReviewArchive | null> {
  const { data, error } = await supabase.rpc('next_review_archive', { p_skip: skip });
  if (error) fail(error.message);
  const rows = (data ?? []) as ReviewArchive[];
  return rows[0] ?? null;
}

/** Downloads an archive through a short-lived signed URL and reads its cases. */
export async function loadArchiveCases(storagePath: string): Promise<ReviewCase[]> {
  const { data, error } = await supabase.storage.from(BUCKET_NAME).createSignedUrl(storagePath, 60);
  if (error || !data?.signedUrl) fail(error?.message || 'Could not open the archive.');
  const response = await fetch(data!.signedUrl);
  if (!response.ok) fail(`HTTP ${response.status} while downloading the archive.`);
  const entries = await extractNormalizedZipEntries(new Uint8Array(await response.arrayBuffer()));
  if (!entries) fail('The archive could not be unzipped.');
  return parseArchiveCases(entries!);
}

export async function submitCaseReview(input: {
  uploadId: string;
  caseId: string;
  scores: ReviewScores;
  verdict: ReviewVerdict;
  notes: string;
  task: string;
  language: string;
}): Promise<void> {
  const { error } = await supabase.rpc('submit_case_review', {
    p_upload_id: input.uploadId,
    p_case_id: input.caseId,
    p_scores: input.scores,
    p_verdict: input.verdict,
    p_notes: input.notes.trim() || null,
    p_task: input.task,
    p_language: input.language,
  });
  if (error) fail(error.message);
}

export async function fetchContributorReviewStats(): Promise<ContributorReviewStat[]> {
  const { data, error } = await supabase.rpc('contributor_review_stats');
  if (error) fail(error.message);
  return ((data ?? []) as ContributorReviewStat[]).map((r) => ({
    ...r,
    avg_overall: r.avg_overall == null ? null : Number(r.avg_overall),
    sample_rate: Number(r.sample_rate),
  }));
}

export async function fetchRecentCaseReviews(limit = 25): Promise<CaseReviewRow[]> {
  const { data, error } = await supabase
    .from('case_reviews')
    .select('id, upload_id, corpus_seq, case_id, task, author_id, reviewer_id, overall, verdict, notes, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) fail(error.message);
  return ((data ?? []) as CaseReviewRow[]).map((r) => ({ ...r, overall: Number(r.overall) }));
}
