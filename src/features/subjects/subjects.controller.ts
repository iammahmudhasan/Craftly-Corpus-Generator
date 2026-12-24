import { useCallback, useEffect, useState } from 'react';
import { chooseSubject, fetchSubjectBoard } from './subjects.service';
import type { SubjectBoard } from './subjects.types';

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function useSubjects() {
  const [board, setBoard] = useState<SubjectBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setBoard(await fetchSubjectBoard());
      setError(null);
    } catch (err) {
      setError(message(err));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const choose = async (subject: string, userId?: string): Promise<boolean> => {
    setBusy(true);
    try {
      await chooseSubject(subject, userId);
      await load();
      return true;
    } catch (err) {
      setError(message(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { board, error, busy, choose };
}
