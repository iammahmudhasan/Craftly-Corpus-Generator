import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadArchiveCases } from './review.service';
import { exemplarContent } from './reviewCoaching.model';
import {
  featureExemplar,
  fetchCaseExemplars,
  fetchDefectTrends,
  fetchExemplarCandidates,
  setExemplarActive,
} from './reviewCoaching.service';
import { fetchMyCaseFeedback } from './reviewFeedback.service';
import type { ReviewCase } from './review.types';
import type { CaseExemplar, DefectTrends, ExemplarCandidate } from './reviewCoaching.types';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Defect trends for the last N weeks (admin). */
export function useDefectTrends(weeks: number, refreshKey: number) {
  const [trends, setTrends] = useState<DefectTrends | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchDefectTrends(weeks)
      .then((t) => !cancelled && (setTrends(t), setError(null)))
      .catch((e) => !cancelled && setError(errText(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [weeks, refreshKey]);

  return { trends, error, loading };
}

/** Exemplar library for any signed-in user, filtered by task on the client. */
export function useExemplarLibrary() {
  const [exemplars, setExemplars] = useState<CaseExemplar[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setExemplars(await fetchCaseExemplars());
      setError(null);
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { exemplars, loading, error, reload };
}

/** Admin: candidates to feature (opened from their archive), and the featured list. */
export function useExemplarAdmin(refreshKey: number) {
  const library = useExemplarLibrary();
  const [candidates, setCandidates] = useState<ExemplarCandidate[]>([]);
  const [open, setOpen] = useState<{ candidate: ExemplarCandidate; reviewCase: ReviewCase | null; error: string | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { reload: reloadLibrary } = library;

  const reload = useCallback(async () => {
    try {
      setCandidates(await fetchExemplarCandidates());
      setError(null);
    } catch (e) {
      setError(errText(e));
    }
    await reloadLibrary();
  }, [reloadLibrary]);

  useEffect(() => {
    void reload();
  }, [reload, refreshKey]);

  const preview = useCallback(async (candidate: ExemplarCandidate) => {
    setOpen({ candidate, reviewCase: null, error: null });
    try {
      const cases = await loadArchiveCases(candidate.storage_path);
      const found = cases.find((c) => c.caseId === candidate.case_id) ?? null;
      setOpen({ candidate, reviewCase: found, error: found ? null : 'This case is no longer in the archive.' });
    } catch (e) {
      setOpen({ candidate, reviewCase: null, error: errText(e) });
    }
  }, []);

  const feature = useCallback(
    async (note: string) => {
      if (!open?.reviewCase) return false;
      setSaving(true);
      try {
        await featureExemplar(open.candidate.upload_id, exemplarContent(open.reviewCase), note);
        setOpen(null);
        await reload();
        return true;
      } catch (e) {
        setError(errText(e));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [open, reload]
  );

  const toggle = useCallback(
    async (ex: CaseExemplar) => {
      try {
        await setExemplarActive(ex.id, !ex.is_active);
        await reloadLibrary();
      } catch (e) {
        setError(errText(e));
      }
    },
    [reloadLibrary]
  );

  return { candidates, featured: library.exemplars, open, close: () => setOpen(null), preview, feature, toggle, saving, error: error ?? library.error };
}

/** Number of reviewed cases with problems the contributor has not read yet (for the upload notice). */
export function useUnreadProblemCount() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let cancelled = false;
    fetchMyCaseFeedback()
      .then((items) => {
        if (cancelled) return;
        setCount(items.filter((f) => !f.acknowledged_at && (f.final_verdict === 'needs_fix' || f.final_verdict === 'rejected')).length);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return useMemo(() => ({ count }), [count]);
}
