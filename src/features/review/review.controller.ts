import { useCallback, useEffect, useRef, useState } from 'react';
import { matchAssignments, pickSampleCases, withGateFlags } from './review.model';
import {
  claimReviewCases,
  fetchGateFlags,
  fetchNextReviewTask,
  loadArchiveCases,
  skipReviewArchive,
  submitCaseReview,
} from './review.service';
import type { ReviewCase, ReviewItem, ReviewSubmission, ReviewTask } from './review.types';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const MAX_ATTEMPTS = 6;

/** Turns a server task into claimed, readable cases, a reason to skip the archive, or a retry. */
async function prepareTask(task: ReviewTask): Promise<{ items: ReviewItem[] } | { skip: string } | { retry: true }> {
  let cases: ReviewCase[];
  try {
    cases = await loadArchiveCases(task.storage_path);
  } catch {
    return { skip: 'unreadable' };
  }
  if (cases.length === 0) return { skip: 'no_cases' };
  const flags = await fetchGateFlags(task.upload_id);
  if (task.assignments) {
    const items = matchAssignments(task.assignments, cases);
    return items ? { items: withGateFlags(items, flags) } : { skip: 'case_missing' };
  }
  const picked = pickSampleCases(cases, task.cases_to_review, task.upload_id);
  try {
    const claimed = await claimReviewCases(task.upload_id, picked.map((c) => c.caseId));
    const items = matchAssignments(claimed, cases);
    return items ? { items: withGateFlags(items, flags) } : { skip: 'case_missing' };
  } catch (e) {
    // Another admin claimed it a moment earlier: just ask for the next task.
    if (errText(e).includes('Another admin')) return { retry: true };
    throw e;
  }
}

/**
 * Review queue: asks the server for the next task, claims sampled cases, and walks the
 * admin through them. Unreadable archives are skipped so one bad file never blocks the queue.
 */
export function useReviewQueue() {
  const [task, setTask] = useState<ReviewTask | null>(null);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [queueEmpty, setQueueEmpty] = useState(false);
  const [reviewedThisSession, setReviewedThisSession] = useState(0);

  const loadNext = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const next = await fetchNextReviewTask();
        if (!next) {
          setTask(null);
          setItems([]);
          setQueueEmpty(true);
          return;
        }
        const prepared = await prepareTask(next);
        if ('retry' in prepared) continue;
        if ('skip' in prepared) {
          await skipReviewArchive(next.upload_id, prepared.skip);
          continue;
        }
        setTask(next);
        setItems(prepared.items);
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

  const skipArchive = useCallback(
    async (reason: string) => {
      if (!task) return;
      setLoading(true);
      try {
        await skipReviewArchive(task.upload_id, reason);
      } catch (e) {
        setError(errText(e));
        setLoading(false);
        return;
      }
      await loadNext();
    },
    [task, loadNext]
  );

  const submit = useCallback(
    async (review: ReviewSubmission, seconds: number) => {
      const current = items[index];
      if (!task || !current) return false;
      setSaving(true);
      setError(null);
      try {
        await submitCaseReview(current.assignmentId, review, {
          seconds,
          task: current.reviewCase.task,
          language: current.reviewCase.language,
        });
        setReviewedThisSession((n) => n + 1);
        if (index + 1 < items.length) setIndex(index + 1);
        else await loadNext();
        return true;
      } catch (e) {
        setError(errText(e));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [task, items, index, loadNext]
  );

  return {
    task,
    currentItem: items[index] ?? null,
    caseIndex: index,
    caseTotal: items.length,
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

/** Seconds spent on the current case, counted only while the tab is visible. Resets when `key` changes. */
export function useActiveSeconds(key: string) {
  const [seconds, setSeconds] = useState(0);
  const total = useRef(0);
  const since = useRef<number | null>(null);

  useEffect(() => {
    total.current = 0;
    since.current = document.visibilityState === 'visible' ? Date.now() : null;
    setSeconds(0);
    const elapsed = () => total.current + (since.current ? (Date.now() - since.current) / 1000 : 0);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') since.current = Date.now();
      else {
        total.current = elapsed();
        since.current = null;
      }
    };
    const tick = window.setInterval(() => setSeconds(Math.floor(elapsed())), 1000);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [key]);

  const read = useCallback(() => total.current + (since.current ? (Date.now() - since.current) / 1000 : 0), []);
  return { seconds, read };
}
