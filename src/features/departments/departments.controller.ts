import { useCallback, useEffect, useRef, useState } from 'react';
import type { DepartmentId } from '../../types/database';
import { fetchHandbook, fetchItems, fetchOverview, fetchUnitPeople } from './departments.service';
import type { DepartmentItem, DepartmentOverview, Handbook, UnitKey, UnitPeoplePage } from './departments.types';

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Loads once, again when `load` changes, and on reload. An older answer never replaces a newer one. */
function useLoaded<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const next = await load();
      if (mine !== turn.current) return;
      setData(next);
      setError(null);
    } catch (err) {
      if (mine === turn.current) setError(message(err));
    }
  }, [load]);
  useEffect(() => {
    void reload();
    return () => {
      turn.current += 1;
    };
  }, [reload]);
  return { data, error, reload };
}

export function useDepartmentOverview() {
  const loaded = useLoaded<DepartmentOverview>(fetchOverview);
  const { reload } = loaded;
  // Coming back to the tab: somebody may have asked to join, or have been placed.
  useEffect(() => {
    const onReturn = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [reload]);
  return loaded;
}

export const useDepartmentItems = (department: DepartmentId) => useLoaded<DepartmentItem[]>(useCallback(() => fetchItems(department), [department]));

export const useHandbook = (department: DepartmentId) => useLoaded<Handbook | null>(useCallback(() => fetchHandbook(department), [department]));

export function useUnitPeople(unit: UnitKey) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState<UnitPeoplePage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const turn = useRef(0);
  const load = useCallback(
    async (offset: number) => {
      const mine = ++turn.current;
      setLoading(true);
      try {
        const next = await fetchUnitPeople(unit, search, offset);
        if (mine !== turn.current) return;
        setPage((prev) => (offset > 0 && prev ? { ...next, rows: [...prev.rows, ...next.rows] } : next));
        setError(null);
      } catch (err) {
        if (mine === turn.current) setError(message(err));
      } finally {
        if (mine === turn.current) setLoading(false);
      }
    },
    [unit, search]
  );
  useEffect(() => {
    const timer = setTimeout(() => void load(0), search ? 250 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);
  return { search, setSearch, page, error, loading, reload: () => load(0), showMore: () => load(page?.rows.length ?? 0) };
}
