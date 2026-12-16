import { useCallback, useEffect, useRef, useState } from 'react';
import { pickSampleCases } from './review.model';
import {
  fetchContributorReviewStats,
  fetchNextReviewArchive,
  fetchRecentCaseReviews,
  loadArchiveCases,
  submitCaseReview,
} from './review.service';
import type {
  CaseReviewRow,
  ContributorReviewStat,
  ReviewArchive,
  ReviewCase,
  ReviewScores,
  ReviewVerdict,
} from './review.types';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Review queue: fetches an archive, samples cases, and walks the admin through them. */
export function useReviewQueue() {
  const [archive, setArchive] = useState<ReviewArchive | null>(null);
  const [cases, setCases] = useState<ReviewCase[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [queueEmpty, setQueueEmpty] = useState(false);
  const [reviewedThisSession, setReviewedThisSession] = useState(0);
  const skipped = useRef<string[]>([]);

  const loadNext = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // An archive that cannot be read is skipped so one bad file never blocks the queue.
      for (let attempt = 0; attempt < 5; attempt++) {
        const next = await fetchNextReviewArchive(skipped.current);
        if (!next) {
          setArchive(null);
          setCases([]);
          setQueueEmpty(true);
          return;
        }
        const all = await loadArchiveCases(next.storage_path).catch(() => [] as ReviewCase[]);
        if (all.length === 0) {
          skipped.current.push(next.upload_id);
          continue;
        }
        setArchive(next);
        setCases(pickSampleCases(all, next.cases_to_review, next.upload_id));
        setIndex(0);
        setQueueEmpty(false);
        return;
      }
      setError('Several archives in a row could not be read. Try again.');
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNext();
  }, [loadNext]);

  const skipArchive = useCallback(() => {
    if (archive) skipped.current.push(archive.upload_id);
    void loadNext();
  }, [archive, loadNext]);

  const submit = useCallback(
    async (scores: ReviewScores, verdict: ReviewVerdict, notes: string) => {
      const current = cases[index];
      if (!archive || !current) return false;
      setSaving(true);
      setError(null);
      try {
        await submitCaseReview({
          uploadId: archive.upload_id,
          caseId: current.caseId,
          scores,
          verdict,
          notes,
          task: current.task,
          language: current.language,
        });
        setReviewedThisSession((n) => n + 1);
        if (index + 1 < cases.length) setIndex(index + 1);
        else await loadNext();
        return true;
      } catch (e) {
        setError(errText(e));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [archive, cases, index, loadNext]
  );

  return {
    archive,
    currentCase: cases[index] ?? null,
    caseIndex: index,
    caseTotal: cases.length,
    loading,
    saving,
    error,
    queueEmpty,
    reviewedThisSession,
    loadNext,
    skipArchive,
    submit,
  };
}

/** Contributor quality board and the latest reviews. */
export function useReviewInsights(refreshKey: number) {
  const [stats, setStats] = useState<ContributorReviewStat[]>([]);
  const [recent, setRecent] = useState<CaseReviewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, r] = await Promise.all([fetchContributorReviewStats(), fetchRecentCaseReviews()]);
      setStats(s);
      setRecent(r);
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, refreshKey]);

  return { stats, recent, loading, error, reload };
}
