import { supabase } from '../../lib/supabase';
import { createArchiveLink } from '../uploads';
import { extractNormalizedZipEntries } from '../../lib/zipContentInspect';
import { describeReviewError, parseArchiveCases } from './review.model';
import type { GateFlagRow, ReviewAssignmentRef, ReviewCase, ReviewSubmission, ReviewTask } from './review.types';
import { askServer } from '../../lib/askServer';

/** Throws a readable error for a database error code. */
export const fail = (message: string): never => {
  throw new Error(describeReviewError(message));
};

/** Next unit of work: resume my claims, a second review or gold case, or a new archive. Blind. */
export async function fetchNextReviewTask(): Promise<ReviewTask | null> {
  const { data, error } = await supabase.rpc('next_review_task');
  if (error) fail(error.message);
  const row = ((data ?? []) as ReviewTask[])[0];
  if (!row) return null;
  return {
    ...row,
    sample_rate: row.sample_rate == null ? null : Number(row.sample_rate),
    assignments: Array.isArray(row.assignments) ? row.assignments : null,
  };
}

/** Claims the sampled cases of a new archive for 45 minutes. */
export async function claimReviewCases(uploadId: string, caseIds: string[]): Promise<ReviewAssignmentRef[]> {
  const { data, error } = await supabase.rpc('claim_review_cases', { p_upload_id: uploadId, p_case_ids: caseIds });
  if (error) fail(error.message);
  return (data ?? []) as ReviewAssignmentRef[];
}

/** Releases my claims on an archive and stops it being offered to me again. */
export async function skipReviewArchive(uploadId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('skip_review_archive', { p_upload_id: uploadId, p_reason: reason });
  if (error) fail(error.message);
}

/** Downloads an archive through a short-lived signed URL and reads its cases. */
export async function loadArchiveCases(storagePath: string): Promise<ReviewCase[]> {
  let signedUrl = '';
  try {
    signedUrl = await createArchiveLink(storagePath, 60);
  } catch (err) {
    fail(err instanceof Error ? err.message : 'Could not open the archive.');
  }
  const response = await askServer(signedUrl);
  if (!response.ok) fail(`HTTP ${response.status} while downloading the archive.`);
  const entries = await extractNormalizedZipEntries(new Uint8Array(await response.arrayBuffer()));
  if (!entries) fail('The archive could not be unzipped.');
  return parseArchiveCases(entries!);
}

export async function submitCaseReview(
  assignmentId: string,
  review: ReviewSubmission,
  context: { seconds: number; task: string; language: string }
): Promise<void> {
  const { error } = await supabase.rpc('submit_case_review', {
    p_assignment_id: assignmentId,
    p_scores: review.scores,
    p_verdict: review.verdict,
    p_notes: review.notes.trim() || null,
    p_error_tags: review.errorTags,
    p_highlights: review.highlights.map((h) => ({
      message_index: h.message_index,
      quote: h.quote,
      ...(h.note.trim() ? { note: h.note.trim() } : {}),
    })),
    p_seconds_spent: Math.max(0, Math.round(context.seconds)),
    p_task: context.task,
    p_language: context.language,
  });
  if (error) fail(error.message);
}

/** Open batch-gate flags of one archive's cases. A failed read returns none: the server still refuses the approval. */
export async function fetchGateFlags(uploadId: string): Promise<GateFlagRow[]> {
  const { data, error } = await supabase.rpc('gate_flags_for_review', { p_upload_id: uploadId });
  if (error || !Array.isArray(data)) return [];
  return data as GateFlagRow[];
}
