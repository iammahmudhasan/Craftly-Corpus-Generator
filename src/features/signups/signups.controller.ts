import { useCallback, useEffect, useMemo, useState } from 'react';
import { countPending, pendingIds } from './signups.model';
import { decideSignupRequest, decideSignupRequests, fetchSignupRequests } from './signups.service';
import type { SignupDecision, SignupRequest } from './signups.types';

/** Loads sign-up requests and records an admin's decision. */
export function useSignupRequests(marker: string, onDecided: () => void) {
  const [rows, setRows] = useState<SignupRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRows(await fetchSignupRequests());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, marker]);

  const decide = useCallback(
    async (userId: string, decision: SignupDecision) => {
      setBusyId(userId);
      setError(null);
      try {
        await decideSignupRequest(userId, decision);
        await reload();
        onDecided();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusyId(null);
      }
    },
    [reload, onDecided]
  );

  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const waiting = useMemo(() => pendingIds(rows), [rows]);
  // A request decided meanwhile drops out of the selection.
  const chosen = useMemo(() => waiting.filter((id) => selected.has(id)), [waiting, selected]);
  const toggle = useCallback((id: string) => {
    setSelected((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);
  const toggleAll = () => setSelected(chosen.length === waiting.length ? new Set() : new Set(waiting));

  const decideChosen = async (decision: SignupDecision) => {
    setBusyId('chosen');
    setError(null);
    try {
      await decideSignupRequests(chosen, decision);
      setSelected(new Set());
      await reload();
      onDecided();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  const pending = useMemo(() => countPending(rows), [rows]);
  const pendingRows = useMemo(() => rows.filter((r) => r.status === 'pending'), [rows]);
  const rejectedRows = useMemo(() => rows.filter((r) => r.status === 'rejected'), [rows]);
  return { pendingRows, rejectedRows, pending, loading, error, busyId, reload, decide, waiting, chosen, toggle, toggleAll, decideChosen };
}
