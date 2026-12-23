import { useCallback, useEffect, useRef, useState } from 'react';
import { startPoll } from '../../lib/poll';
import { isSupabaseConfigured } from '../../lib/supabase';
import { INBOX_EVENT } from './notificationInbox.controller';
import { readWorkWorkspaceCache, writeWorkWorkspaceCache } from './workspace.model';
import { fetchWorkWorkspaceSnapshot } from './workspace.service';
import type { CachedWorkWorkspaceState, WorkAttendanceRecord, WorkLeaveRequestRecord, WorkTaskRecord } from './workspace.types';

/** Opening Work or coming back to the tab reloads the lists, but not more often than this. */
const WORK_RELOAD_MIN_MS = 30_000;
/** Without a reason to ask. A failed read is asked again within seconds (lib/poll). */
const EVERY_MS = [3_600_000, 4_200_000] as const;

const NOTHING: CachedWorkWorkspaceState = { tasks: [], attendance: [], leaves: [], known: false };

/**
 * Work, attendance and leave: from this device first, then from the server. `known` is false until
 * one of the two really answered, so that no page calls a list empty that is only not here yet.
 */
export function useWorkLists(userId: string | null, reviewsUnit: boolean, refreshKey: number, workOpen: boolean) {
  const [lists, setLists] = useState<CachedWorkWorkspaceState>(NOTHING);
  // Handlers can run from an older render (e.g. attendance auto-marked right after a task
  // submit), so changes always start from the latest lists, never from closures.
  const latestRef = useRef(lists);
  const reloadRef = useRef<() => void>(() => undefined);

  const show = useCallback((next: CachedWorkWorkspaceState) => {
    latestRef.current = next;
    setLists(next);
  }, []);

  useEffect(() => {
    if (!userId) {
      show(NOTHING);
      return;
    }
    show(readWorkWorkspaceCache(userId));
    if (!isSupabaseConfigured) return;

    let cancelled = false;
    let loadedAt = 0;
    let wanted = true;
    const poll = startPoll(
      async () => {
        if (!wanted && Date.now() - loadedAt < WORK_RELOAD_MIN_MS) return true;
        wanted = false;
        const { lists: next, complete } = await fetchWorkWorkspaceSnapshot({ userId, reviewsUnit, fallback: () => latestRef.current });
        if (cancelled) return true;
        show(next);
        writeWorkWorkspaceCache(userId, next);
        if (complete) loadedAt = Date.now();
        return complete;
      },
      { every: () => EVERY_MS }
    );

    // A new request or a decision comes with a notification; that reloads the lists. A live
    // connection per open page would stop at 200 people (docs/decisions/0026).
    let unread: number | null = null;
    const onInbox = (e: Event) => {
      const count = Number((e as CustomEvent).detail) || 0;
      if (unread !== null && count > unread) {
        wanted = true;
        poll.soon();
      }
      unread = count;
    };
    reloadRef.current = () => poll.soon();
    window.addEventListener(INBOX_EVENT, onInbox);
    return () => {
      cancelled = true;
      reloadRef.current = () => undefined;
      window.removeEventListener(INBOX_EVENT, onInbox);
      poll.stop();
    };
  }, [userId, reviewsUnit, refreshKey, show]);

  useEffect(() => {
    if (workOpen) reloadRef.current();
  }, [workOpen]);

  const change = useCallback(
    (patch: Partial<CachedWorkWorkspaceState>) => {
      show({ ...latestRef.current, ...patch });
      writeWorkWorkspaceCache(userId, latestRef.current);
    },
    [userId, show]
  );
  const onWorkTasksChange = useCallback((update: (now: WorkTaskRecord[]) => WorkTaskRecord[]) => change({ tasks: update(latestRef.current.tasks) }), [change]);
  const onWorkAttendanceChange = useCallback((update: (now: WorkAttendanceRecord[]) => WorkAttendanceRecord[]) => change({ attendance: update(latestRef.current.attendance) }), [change]);
  const onWorkLeavesChange = useCallback((update: (now: WorkLeaveRequestRecord[]) => WorkLeaveRequestRecord[]) => change({ leaves: update(latestRef.current.leaves) }), [change]);

  return {
    workTasks: lists.tasks,
    attendanceRecords: lists.attendance,
    leaveRequests: lists.leaves,
    uploadDays: lists.uploadDays,
    workKnown: lists.known,
    onWorkTasksChange,
    onWorkAttendanceChange,
    onWorkLeavesChange,
  };
}
