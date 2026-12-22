import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { isCeoPosition } from '../../lib/workspaceDepartments';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  resolveWorkspaceRoleTitle,
  resolveWorkspaceSectionFromHash,
  type WorkspaceSection,
  type WorkspaceUploadSummaryRow,
} from '../../lib/workspaceNav';
import { readWorkWorkspaceCache, writeWorkWorkspaceCache } from './workspace.model';
import { fetchWorkWorkspaceSnapshot, fetchWorkspaceSummaryRows } from './workspace.service';
import type {
  UploadDay,
  WorkAttendanceRecord,
  WorkLeaveRequestRecord,
  WorkTaskRecord,
} from './workspace.types';
import { INBOX_EVENT } from './notificationInbox.controller';
import { canReviewWork } from './workSection.model';

/** Opening Work or coming back to the tab reloads the lists, but not more often than this. */
const WORK_RELOAD_MIN_MS = 30_000;

/** Coordinates workspace navigation, summary sync, work realtime subscriptions, and role resolution. */
export function useWorkspaceAppController() {
  const { user, profile, loading, isProfileLoading, isPasswordRecovery, signOut } = useAuth();
  const isResolvingProfile = isProfileLoading && !profile;
  const isCeoProfile = Boolean(profile?.is_ceo) || isCeoPosition(profile?.position_title);
  const isAdmin =
    !isResolvingProfile &&
    (String(profile?.role || '').trim().toLowerCase() === 'admin' || isCeoProfile);

  const reviewsUnit = canReviewWork({ isCeo: isCeoProfile, positionTitle: String(profile?.position_title ?? '') });

  const [adminViewMode, setAdminViewMode] = useState<'all' | 'mine'>('all');
  const [refreshKey, setRefreshKey] = useState(0);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [activeSection, setActiveSection] = useState<WorkspaceSection>(() =>
    typeof window !== 'undefined' ? resolveWorkspaceSectionFromHash(window.location.hash) : 'home'
  );
  const [summaryRows, setSummaryRows] = useState<WorkspaceUploadSummaryRow[]>([]);
  const [summaryTotalCount, setSummaryTotalCount] = useState(0);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [workTasks, setWorkTasks] = useState<WorkTaskRecord[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<WorkAttendanceRecord[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<WorkLeaveRequestRecord[]>([]);
  const [uploadDays, setUploadDays] = useState<UploadDay[]>();

  const reloadWorkRef = useRef<() => void>(() => undefined);

  const handleSelectSection = useCallback((section: WorkspaceSection) => {
    setActiveSection(section);
    if (typeof window !== 'undefined') {
      const targetHash = `#${section}`;
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, '', targetHash);
      }
    }
  }, []);

  // A fresh sign-in or sign-up opens Home; only a reload of a signed-in page keeps its #section.
  // Without this the hash left from the last visit (often #training) chose the first page.
  const sawSignedOutRef = useRef(false);
  useEffect(() => {
    if (loading) return;
    if (!user) {
      sawSignedOutRef.current = true;
      return;
    }
    if (sawSignedOutRef.current && !isPasswordRecovery) {
      sawSignedOutRef.current = false;
      handleSelectSection('home');
    }
  }, [user, loading, isPasswordRecovery, handleSelectSection]);

  useEffect(() => {
    const onHashChange = () => {
      setActiveSection(resolveWorkspaceSectionFromHash(window.location.hash));
    };
    // A tapped notification opens its page in the tab that is already there.
    const onWorker = (e: MessageEvent) => {
      const data = e.data as { type?: string; url?: string } | null;
      if (data?.type === 'craftly-open' && data.url?.startsWith('/#')) window.location.hash = data.url.slice(2);
    };
    window.addEventListener('hashchange', onHashChange);
    navigator.serviceWorker?.addEventListener('message', onWorker);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      navigator.serviceWorker?.removeEventListener('message', onWorker);
    };
  }, []);

  useEffect(() => {
    if (!user || isPasswordRecovery || isResolvingProfile) return;
    let cancelled = false;
    setSummaryLoading(true);

    const load = async () => {
      try {
        const res = await fetchWorkspaceSummaryRows({
          userId: user.id,
          mineOnly: !isAdmin || adminViewMode === 'mine',
        });
        if (!cancelled && res) {
          setSummaryRows(res.rows);
          setSummaryTotalCount(res.totalCount);
        }
      } catch {
        // Non-fatal: keep prior summary snapshot on transient network hiccup
      } finally {
        if (!cancelled) setSummaryLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [user, isPasswordRecovery, isResolvingProfile, isAdmin, adminViewMode, refreshKey]);

  useEffect(() => {
    if (!user || isPasswordRecovery || isResolvingProfile) {
      setWorkTasks([]);
      setAttendanceRecords([]);
      setLeaveRequests([]);
      setUploadDays(undefined);
      return;
    }

    const cached = readWorkWorkspaceCache(user.id);
    setWorkTasks(cached.tasks);
    setAttendanceRecords(cached.attendance);
    setLeaveRequests(cached.leaves);
    setUploadDays(cached.uploadDays);

    if (!isSupabaseConfigured) return;
    let cancelled = false;
    let loadedAt = 0;
    let current = cached;

    const loadWork = async () => {
      loadedAt = Date.now();
      try {
        const next = await fetchWorkWorkspaceSnapshot({ userId: user.id, reviewsUnit, fallback: current });
        if (cancelled) return;
        setWorkTasks(next.tasks);
        setAttendanceRecords(next.attendance);
        setLeaveRequests(next.leaves);
        setUploadDays(next.uploadDays);
        current = next;
        writeWorkWorkspaceCache(user.id, next);
      } catch {
        // Keep L1 cached work records on transient errors
      }
    };

    void loadWork();

    // A new request or a decision comes with a notification; that reloads the lists. A live
    // connection per open page would stop at 200 people (docs/decisions/0026).
    let unread: number | null = null;
    const onInbox = (e: Event) => {
      const count = Number((e as CustomEvent).detail) || 0;
      if (unread !== null && count > unread) void loadWork();
      unread = count;
    };
    const onReturn = () => {
      const opened = document.visibilityState === 'visible' && Date.now() - loadedAt > WORK_RELOAD_MIN_MS;
      if (opened) void loadWork();
    };
    reloadWorkRef.current = onReturn;
    window.addEventListener(INBOX_EVENT, onInbox);
    document.addEventListener('visibilitychange', onReturn);

    return () => {
      cancelled = true;
      reloadWorkRef.current = () => undefined;
      window.removeEventListener(INBOX_EVENT, onInbox);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [user, isPasswordRecovery, isResolvingProfile, reviewsUnit, refreshKey]);

  useEffect(() => {
    if (activeSection === 'work') reloadWorkRef.current();
  }, [activeSection]);

  // Handlers can run from an older render (e.g. attendance auto-marked right after a task
  // submit), so the cache is always written from the latest lists, never from closures.
  const latestWorkStateRef = useRef({
    tasks: workTasks,
    attendance: attendanceRecords,
    leaves: leaveRequests,
    uploadDays,
  });
  latestWorkStateRef.current = { tasks: workTasks, attendance: attendanceRecords, leaves: leaveRequests, uploadDays };

  const persistWorkState = useCallback(
    (patch: Partial<{ tasks: WorkTaskRecord[]; attendance: WorkAttendanceRecord[]; leaves: WorkLeaveRequestRecord[] }>) => {
      latestWorkStateRef.current = { ...latestWorkStateRef.current, ...patch };
      writeWorkWorkspaceCache(user?.id, latestWorkStateRef.current);
    },
    [user?.id]
  );

  const handleWorkTasksChange = useCallback(
    (update: (current: WorkTaskRecord[]) => WorkTaskRecord[]) => {
      const next = update(latestWorkStateRef.current.tasks);
      setWorkTasks(next);
      persistWorkState({ tasks: next });
    },
    [persistWorkState]
  );

  const handleWorkAttendanceChange = useCallback(
    (update: (current: WorkAttendanceRecord[]) => WorkAttendanceRecord[]) => {
      const next = update(latestWorkStateRef.current.attendance);
      setAttendanceRecords(next);
      persistWorkState({ attendance: next });
    },
    [persistWorkState]
  );

  const handleWorkLeavesChange = useCallback(
    (update: (current: WorkLeaveRequestRecord[]) => WorkLeaveRequestRecord[]) => {
      const next = update(latestWorkStateRef.current.leaves);
      setLeaveRequests(next);
      persistWorkState({ leaves: next });
    },
    [persistWorkState]
  );

  const handleUploadSuccess = () => {
    setRefreshKey((prev) => prev + 1);
  };

  const displayName =
    profile?.full_name ||
    (typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()
      ? user.user_metadata.full_name.trim()
      : null) ||
    user?.email?.split('@')[0] ||
    'Member';

  const displayAvatarUrl =
    profile?.avatar_url ??
    (typeof user?.user_metadata?.avatar_url === 'string' && user.user_metadata.avatar_url.trim()
      ? user.user_metadata.avatar_url.trim()
      : null);

  const roleTitle = resolveWorkspaceRoleTitle({
    isResolvingProfile,
    profilePositionTitle: profile?.position_title,
    isCeo: isCeoProfile,
  });

  const sharedSectionProps = {
    rows: summaryRows,
    totalCount: summaryTotalCount,
    loading: summaryLoading,
    isAdmin,
    isResolvingProfile,
    adminFilterMineOnly: adminViewMode === 'mine',
    displayName,
    roleTitle,
    userId: user?.id ?? null,
    userEmail: user?.email ?? null,
    profile,
    workTasks,
    attendanceRecords,
    leaveRequests,
    uploadDays,
    onWorkTasksChange: handleWorkTasksChange,
    onWorkAttendanceChange: handleWorkAttendanceChange,
    onWorkLeavesChange: handleWorkLeavesChange,
    onNavigateSection: handleSelectSection,
  };

  return {
    user,
    profile,
    loading,
    isResolvingProfile,
    isPasswordRecovery,
    isAdmin,
    adminViewMode,
    setAdminViewMode,
    refreshKey,
    setRefreshKey,
    showProfileModal,
    setShowProfileModal,
    activeSection,
    handleSelectSection,
    handleUploadSuccess,
    signOut,
    displayName,
    displayAvatarUrl,
    roleTitle,
    sharedSectionProps,
  };
}
