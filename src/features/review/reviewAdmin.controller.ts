import { useCallback, useEffect, useState } from 'react';
import {
  adjudicateCase,
  fetchArchiveReviewFlags,
  fetchContributorReviewStats,
  fetchDisputedCases,
  fetchGoldCases,
  fetchRecentCaseReviews,
  fetchReviewQualitySummary,
  makeGoldCase,
  setGoldCaseActive,
} from './reviewAdmin.service';
import { loadArchiveCases } from './review.service';
import type { CaseReviewRow, ContributorReviewStat, ReviewCase } from './review.types';
import type { ArchiveReviewFlag, DisputedCase, GoldCase, ReviewQualitySummary } from './reviewAdmin.types';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Generic loader: data, loading, error and reload for one admin view. */
function useLoad<T>(load: () => Promise<T>, initial: T, refreshKey: number) {
  const [data, setData] = useState<T>(initial);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await load());
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void reload();
  }, [reload, refreshKey]);

  return { data, loading, error, setError, reload };
}

const loadInsights = async () => {
  const [stats, recent] = await Promise.all([fetchContributorReviewStats(), fetchRecentCaseReviews()]);
  return { stats, recent };
};

/** Contributor quality board and the latest reviews (with "make gold" on each review). */
export function useReviewInsights(refreshKey: number) {
  const s = useLoad<{ stats: ContributorReviewStat[]; recent: CaseReviewRow[] }>(loadInsights, { stats: [], recent: [] }, refreshKey);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [madeGold, setMadeGold] = useState<Set<string>>(new Set());

  const markGold = useCallback(
    async (reviewId: string, note: string) => {
      setBusyId(reviewId);
      try {
        await makeGoldCase(reviewId, note);
        setMadeGold((prev) => new Set(prev).add(reviewId));
      } catch (e) {
        s.setError(errText(e));
      } finally {
        setBusyId(null);
      }
    },
    [s]
  );

  return { stats: s.data.stats, recent: s.data.recent, loading: s.loading, error: s.error, reload: s.reload, markGold, busyId, madeGold };
}

/** Reviewer reliability: agreement, kappa, gold accuracy and speed. */
export function useReviewQualitySummary(refreshKey: number) {
  const s = useLoad<ReviewQualitySummary | null>(fetchReviewQualitySummary, null, refreshKey);
  return { summary: s.data, loading: s.loading, error: s.error, reload: s.reload };
}

/** Disputed cases and the adjudication action. */
export function useDisputes(refreshKey: number, onResolved: () => void) {
  const s = useLoad<DisputedCase[]>(fetchDisputedCases, [], refreshKey);
  const [saving, setSaving] = useState(false);

  const resolve = useCallback(
    async (input: Parameters<typeof adjudicateCase>[0]) => {
      setSaving(true);
      try {
        await adjudicateCase(input);
        await s.reload();
        onResolved();
        return true;
      } catch (e) {
        s.setError(errText(e));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [s, onResolved]
  );

  return { disputes: s.data, loading: s.loading, error: s.error, reload: s.reload, resolve, saving };
}

/** Gold cases with their pass rate, and switching one on or off. */
export function useGoldCases(refreshKey: number) {
  const s = useLoad<GoldCase[]>(fetchGoldCases, [], refreshKey);

  const toggle = useCallback(
    async (gold: GoldCase) => {
      try {
        await setGoldCaseActive(gold.id, !gold.is_active);
        await s.reload();
      } catch (e) {
        s.setError(errText(e));
      }
    },
    [s]
  );

  return { gold: s.data, loading: s.loading, error: s.error, reload: s.reload, toggle };
}

/** Archives whose reviewed cases say the whole archive needs attention. */
export function useArchiveFlags(refreshKey: number) {
  const s = useLoad<ArchiveReviewFlag[]>(fetchArchiveReviewFlags, [], refreshKey);
  return { flags: s.data, loading: s.loading, error: s.error, reload: s.reload };
}

/** Loads one case's content from its archive (for adjudication). */
export function useArchiveCase(storagePath: string | null, caseId: string | null) {
  const [reviewCase, setReviewCase] = useState<ReviewCase | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!storagePath || !caseId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setReviewCase(null);
    loadArchiveCases(storagePath)
      .then((cases) => {
        if (cancelled) return;
        const found = cases.find((c) => c.caseId === caseId) ?? null;
        setReviewCase(found);
        if (!found) setError('This case is no longer in the archive.');
      })
      .catch((e) => !cancelled && setError(errText(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [storagePath, caseId]);

  return { reviewCase, loading, error };
}
