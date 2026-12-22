import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import type { WorkspaceToday } from './today.model';

/** The last answer, so going between Home and Work does not start empty. In memory only. */
let last: { userId: string; today: WorkspaceToday } | null = null;

export function useWorkspaceToday(userId: string | null | undefined, markedToday: boolean) {
  const [today, setToday] = useState<WorkspaceToday | null>(() => (last && last.userId === userId ? last.today : null));
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    const { data, error: failed } = await supabase.rpc('workspace_today', { p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
    if (failed) {
      setError('The numbers could not be loaded. Try again in a moment.');
      return;
    }
    last = { userId, today: data as WorkspaceToday };
    setToday(last.today);
    setError(null);
  }, [userId]);

  // Marking the own attendance changes the count, so it loads again.
  useEffect(() => {
    void load();
  }, [load, markedToday]);
  useEffect(() => {
    const onReturn = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [load]);

  return { today, error };
}
