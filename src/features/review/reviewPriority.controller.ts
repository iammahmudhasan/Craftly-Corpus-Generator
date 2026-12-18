import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchReviewPriorityPlan } from './reviewPriority.service';
import { summarisePriority } from './reviewPriority.model';
import type { ReviewPriorityRow } from './reviewPriority.types';

/** Loads the review plan and its totals; reloads when the queue saves a review. */
export function useReviewPriority(refreshKey: number) {
  const [rows, setRows] = useState<ReviewPriorityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRows(await fetchReviewPriorityPlan());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, refreshKey]);

  const summary = useMemo(() => summarisePriority(rows), [rows]);
  return { rows, summary, loading, error, reload };
}
