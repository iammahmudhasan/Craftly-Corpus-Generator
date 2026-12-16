import { useCallback, useEffect, useMemo, useState } from 'react';
import { acknowledgeCaseFeedback, fetchMyCaseFeedback } from './reviewFeedback.service';
import { summariseFeedback } from './reviewFeedback.model';
import type { CaseFeedback } from './reviewFeedback.types';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The signed-in contributor's review results, with "mark as read". */
export function useMyCaseFeedback() {
  const [items, setItems] = useState<CaseFeedback[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await fetchMyCaseFeedback());
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const acknowledgeAll = useCallback(async () => {
    try {
      await acknowledgeCaseFeedback();
      const now = new Date().toISOString();
      setItems((list) => list.map((f) => (f.status === 'disputed' || f.acknowledged_at ? f : { ...f, acknowledged_at: now })));
    } catch (e) {
      setError(errText(e));
    }
  }, []);

  const summary = useMemo(() => summariseFeedback(items), [items]);
  return { items, summary, loading, error, reload, acknowledgeAll };
}
