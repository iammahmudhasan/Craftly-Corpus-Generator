import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchOrgChart, fetchPeople, fetchSignatures } from './people.service';
import type { OrgChart, PeopleFilter, PeoplePage, SignaturesPage, SigningFilter } from './people.types';

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function useOrgChart() {
  const [chart, setChart] = useState<OrgChart | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setChart(await fetchOrgChart());
      setError(null);
    } catch (err) {
      setError(message(err));
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { chart, error, reload };
}

/** A list from the server with search, filter and "show more". `fetchPage` must keep its identity. */
function usePagedList<P extends { rows: unknown[] }, F extends string>(
  fetchPage: (search: string, filter: F, offset: number) => Promise<P>,
  enabled: boolean,
  first: F
) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<F>(first);
  const [page, setPage] = useState<P | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const turn = useRef(0);

  const load = useCallback(
    async (offset: number) => {
      const mine = ++turn.current;
      setLoading(true);
      try {
        const next = await fetchPage(search, filter, offset);
        // A slower answer to an earlier search is dropped.
        if (mine !== turn.current) return;
        setPage((prev) => (offset > 0 && prev ? { ...next, rows: [...prev.rows, ...next.rows] } : next));
        setError(null);
      } catch (err) {
        if (mine === turn.current) setError(message(err));
      } finally {
        if (mine === turn.current) setLoading(false);
      }
    },
    [fetchPage, search, filter]
  );

  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => void load(0), search ? 250 : 0);
    return () => clearTimeout(timer);
  }, [enabled, load, search]);

  return {
    search,
    setSearch,
    filter,
    setFilter,
    page,
    error,
    loading,
    reload: () => load(0),
    showMore: () => load(page?.rows.length ?? 0),
  };
}

/** The people database. */
export const usePeople = (enabled: boolean, only: PeopleFilter = 'all') => usePagedList<PeoplePage, PeopleFilter>(fetchPeople, enabled, only);

/** Who has signed the Code of Conduct. */
export const useSignatures = () => usePagedList<SignaturesPage, SigningFilter>(fetchSignatures, true, 'signed');

/** Runs one change at a time and keeps its error for the screen. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<unknown>): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (err) {
      setError(message(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}
