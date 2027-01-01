import { useCallback, useEffect, useMemo, useState } from 'react';
import { scoreMember, sortMembers } from './quality.model';
import { fetchMemberQuality } from './quality.service';
import type { QualitySort, ScoredMember } from './quality.types';

/** Nothing is kept in the browser: the numbers are about people and only for the CEOs. */
export function useMemberQuality() {
  const [members, setMembers] = useState<ScoredMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<QualitySort>('score');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setMembers((await fetchMemberQuality()).map(scoreMember));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const sorted = useMemo(() => (members ? sortMembers(members, sort) : null), [members, sort]);
  return { members: sorted, error, loading, sort, setSort, load };
}
