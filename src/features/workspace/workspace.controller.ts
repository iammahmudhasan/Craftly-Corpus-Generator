import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { isCeoPosition } from '../../lib/workspaceDepartments';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import {
  resolveWorkspaceRoleTitle,
  resolveWorkspaceSectionFromHash,
  type WorkspaceSection,
  type WorkspaceUploadSummaryRow,
} from '../../lib/workspaceNav';
import { readWorkWorkspaceCache, writeWorkWorkspaceCache } from './workspace.model';
import { fetchWorkWorkspaceSnapshot, fetchWorkspaceSummaryRows } from './workspace.service';
import type {
  WorkAttendanceRecord,
  WorkLeaveRequestRecord,
  WorkTaskRecord,
} from './workspace.types';
import { uniqueRealtimeChannelName } from '../../lib/realtimeChannel';

/** Coordinates workspace navigation, summary sync, work realtime subscriptions, and role resolution. */
export function useWorkspaceAppController() {
  const { user, profile, loading, isProfileLoading, isPasswordRecovery, signOut } = useAuth();
  const isResolvingProfile = isProfileLoading && !profile;
  const isCeoProfile = Boolean(profile?.is_ceo) || isCeoPosition(profile?.position_title);
  const isAdmin =
    !isResolvingProfile &&
    (String(profile?.role || '').trim().toLowerCase() === 'admin' || isCeoProfile);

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
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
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
      return;
    }

    const cached = readWorkWorkspaceCache(user.id);
    setWorkTasks(cached.tasks);
    setAttendanceRecords(cached.attendance);
    setLeaveRequests(cached.leaves);

    if (!isSupabaseConfigured) return;
    let cancelled = false;

    const loadWork = async () => {
      try {
        const next = await fetchWorkWorkspaceSnapshot(cached);
        if (cancelled) return;
        setWorkTasks(next.tasks);
        setAttendanceRecords(next.attendance);
        setLeaveRequests(next.leaves);
        writeWorkWorkspaceCache(user.id, next);
      } catch {
        // Keep L1 cached work records on transient errors
      }
    };

    void loadWork();

    const channel = supabase
      .channel(uniqueRealtimeChannelName(`work_workspace_sync_${user.id}`))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'work_tasks' }, () => {
        void loadWork();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'work_attendance' }, () => {
        void loadWork();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'work_leave_requests' }, () => {
        void loadWork();
      })
      .subscribe();

    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
  }, [user, isPasswordRecovery, isResolvingProfile, isAdmin, isCeoProfile, refreshKey]);

  // Handlers can run from an older render (e.g. attendance auto-marked right after a task
  // submit), so the cache is always written from the latest lists, never from closures.
  const latestWorkStateRef = useRef({
    tasks: workTasks,
    attendance: attendanceRecords,
    leaves: leaveRequests,
  });
  latestWorkStateRef.current = { tasks: workTasks, attendance: attendanceRecords, leaves: leaveRequests };

  const persistWorkState = useCallback(
    (patch: Partial<{ tasks: WorkTaskRecord[]; attendance: WorkAttendanceRecord[]; leaves: WorkLeaveRequestRecord[] }>) => {
      latestWorkStateRef.current = { ...latestWorkStateRef.current, ...patch };
      writeWorkWorkspaceCache(user?.id, latestWorkStateRef.current);
    },
    [user?.id]
  );

  const handleWorkTasksChange = useCallback(
    (next: WorkTaskRecord[]) => {
      setWorkTasks(next);
      persistWorkState({ tasks: next });
    },
    [persistWorkState]
  );

  const handleWorkAttendanceChange = useCallback(
    (next: WorkAttendanceRecord[]) => {
      setAttendanceRecords(next);
      persistWorkState({ attendance: next });
    },
    [persistWorkState]
  );

  const handleWorkLeavesChange = useCallback(
    (next: WorkLeaveRequestRecord[]) => {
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
    isAdmin,
    isResolvingProfile,
    metadataTitle: user?.user_metadata?.title ?? user?.user_metadata?.job_title,
    profilePositionTitle: profile?.position_title,
    isCeo: isCeoProfile,
    displayName,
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
