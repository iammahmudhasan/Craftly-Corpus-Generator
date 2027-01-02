import { useEffect, useRef, useState } from 'react';
import { keepSeen, lastSeen } from '../../lib/lastSeen';
import { startPoll, type Poll } from '../../lib/poll';
import { supabase } from '../../lib/supabase';
import { todayFrom, type KeptToday, type WorkspaceToday } from './today.model';
import { getTodayDateKey } from './workspace.model';

/** While Home or Work stays open. Coming back to the page asks at once. */
const EVERY_MS = [300_000, 420_000] as const;

/** `marked` is null until it is known whether the own day is marked. Starts with the last answer kept on this device and asks for the new one at the same time. */
export function useWorkspaceToday(userId: string | null | undefined, marked: boolean | null) {
  const [kept, setKept] = useState<KeptToday | null>(() => lastSeen<KeptToday>('today', userId));
  const [error, setError] = useState<string | null>(null);

  const pollRef = useRef<Poll | null>(null);
  const markedRef = useRef(marked);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const poll = startPoll(
      async () => {
        const { data, error: failed } = await supabase.rpc('workspace_today', { p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
        if (cancelled) return true;
        setError(failed ? 'The numbers could not be loaded. Trying again.' : null);
        if (failed) return false;
        const next: KeptToday = { day: getTodayDateKey(), today: data as WorkspaceToday };
        keepSeen('today', userId, next);
        setKept(next);
        return true;
      },
      { every: () => EVERY_MS }
    );
    pollRef.current = poll;
    return () => {
      cancelled = true;
      poll.stop();
    };
  }, [userId]);

  // Marking the own attendance changes the count of everybody, so it asks again; learning that it was marked does not.
  useEffect(() => {
    if (markedRef.current !== null && markedRef.current !== marked) pollRef.current?.soon();
    markedRef.current = marked;
  }, [marked]);

  const today = todayFrom(kept, getTodayDateKey());
  return { today, error: today ? null : error };
}
