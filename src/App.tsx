import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { AuthScreen } from './components/AuthScreen';
import { UploadZone } from './components/UploadZone';
import { UploadsTable } from './components/UploadsTable';
import { CorpusLeaderboardCard } from './components/CorpusLeaderboardCard';
import { R12MixCard } from './components/R12MixCard';
import { CliAccessCard } from './components/CliAccessCard';
import { ProfileModal } from './components/ProfileModal';
import { WorkspaceSidebar } from './components/WorkspaceSidebar';
import { AccountProfileSection } from './components/AccountProfileSection';
import {
  AgentSection,
  ChatSection,
  DepartmentSection,
  FeedbackSection,
  HomeSection,
  NotificationsSection,
  SupportSection,
  TrainingSectionShell,
  WorkSection,
} from './components/WorkspaceSections';
import {
  resolveWorkspaceRoleTitle,
  resolveWorkspaceSectionFromHash,
  type WorkspaceSection,
  type WorkspaceUploadSummaryRow,
} from './lib/workspaceNav';
import { isCeoPosition } from './lib/workspaceDepartments';
import { supabase, isSupabaseConfigured } from './lib/supabase';
import { Loader2 } from 'lucide-react';
import {
  readWorkWorkspaceCache,
  writeWorkWorkspaceCache,
  type WorkAttendanceRecord,
  type WorkLeaveRequestRecord,
  type WorkTaskRecord,
} from './lib/workspaceWork';

export const App: React.FC = () => {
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

    const fetchWorkspaceSummary = async () => {
      try {
        let query = supabase
          .from('corpus_uploads')
          .select(
            'id, batch_id, uploaded_by, original_filename, storage_path, corpus_seq, file_size_bytes, status, training_status, quality_status, is_trashed, created_at',
            { count: 'estimated' }
          )
          .eq('is_trashed', false)
          .neq('status', 'failed')
          .order('created_at', { ascending: false })
          .limit(150);

        if (!isAdmin || adminViewMode === 'mine') {
          query = query.eq('uploaded_by', user.id);
        }

        const { data, count, error } = await query;
        if (!cancelled && !error) {
          setSummaryRows((data ?? []) as WorkspaceUploadSummaryRow[]);
          setSummaryTotalCount(typeof count === 'number' ? count : (data?.length ?? 0));
        }
      } catch {
        // Non-fatal: keep prior summary snapshot on transient network hiccup
      } finally {
        if (!cancelled) setSummaryLoading(false);
      }
    };

    void fetchWorkspaceSummary();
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

    const fetchWorkWorkspace = async () => {
      try {
        const [tasksRes, attRes, leavesRes] = await Promise.all([
          supabase
            .from('work_tasks')
            .select(
              'id, submitted_by, submitter_name, department_id, notes, attachments, status, reviewed_by, reviewed_at, created_at, updated_at'
            )
            .order('created_at', { ascending: false })
            .limit(120),
          supabase
            .from('work_attendance')
            .select('id, user_id, user_name, department_id, attendance_date, status, note, marked_at')
            .order('attendance_date', { ascending: false })
            .limit(120),
          supabase
            .from('work_leave_requests')
            .select(
              'id, requester_id, requester_name, department_id, leave_type, start_date, end_date, reason, status, reviewed_by, reviewed_at, created_at, updated_at'
            )
            .order('created_at', { ascending: false })
            .limit(80),
        ]);

        if (cancelled) return;

        const nextTasks =
          !tasksRes.error && Array.isArray(tasksRes.data)
            ? (tasksRes.data as WorkTaskRecord[])
            : cached.tasks;
        const nextAtt =
          !attRes.error && Array.isArray(attRes.data)
            ? (attRes.data as WorkAttendanceRecord[])
            : cached.attendance;
        const nextLeaves =
          !leavesRes.error && Array.isArray(leavesRes.data)
            ? (leavesRes.data as WorkLeaveRequestRecord[])
            : cached.leaves;

        setWorkTasks(nextTasks);
        setAttendanceRecords(nextAtt);
        setLeaveRequests(nextLeaves);
        writeWorkWorkspaceCache(user.id, {
          tasks: nextTasks,
          attendance: nextAtt,
          leaves: nextLeaves,
        });
      } catch {
        // Keep L1 cached work records on transient errors
      }
    };

    void fetchWorkWorkspace();

    const channel = supabase
      .channel(`work_workspace_sync_${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'work_tasks' }, () => {
        void fetchWorkWorkspace();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'work_attendance' }, () => {
        void fetchWorkWorkspace();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'work_leave_requests' }, () => {
        void fetchWorkWorkspace();
      })
      .subscribe();

    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
  }, [user, isPasswordRecovery, isResolvingProfile, isAdmin, isCeoProfile, refreshKey]);

  const handleWorkTasksChange = useCallback(
    (next: WorkTaskRecord[]) => {
      setWorkTasks(next);
      writeWorkWorkspaceCache(user?.id, {
        tasks: next,
        attendance: attendanceRecords,
        leaves: leaveRequests,
      });
    },
    [user?.id, attendanceRecords, leaveRequests]
  );

  const handleWorkAttendanceChange = useCallback(
    (next: WorkAttendanceRecord[]) => {
      setAttendanceRecords(next);
      writeWorkWorkspaceCache(user?.id, {
        tasks: workTasks,
        attendance: next,
        leaves: leaveRequests,
      });
    },
    [user?.id, workTasks, leaveRequests]
  );

  const handleWorkLeavesChange = useCallback(
    (next: WorkLeaveRequestRecord[]) => {
      setLeaveRequests(next);
      writeWorkWorkspaceCache(user?.id, {
        tasks: workTasks,
        attendance: attendanceRecords,
        leaves: next,
      });
    },
    [user?.id, workTasks, attendanceRecords]
  );

  const handleUploadSuccess = () => {
    setRefreshKey((prev) => prev + 1);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center space-y-4">
        <div className="h-12 w-12 rounded-xl bg-black border border-zinc-200 flex items-center justify-center shadow-sm p-1">
          <img src="/craftly-logo.png" alt="Craftly" className="w-full h-full object-contain" />
        </div>
        <div className="flex items-center space-x-2 text-xs font-mono text-zinc-600">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-black" />
          <span>INITIALIZING SESSION...</span>
        </div>
      </div>
    );
  }

  const isAuthView = !user || isPasswordRecovery;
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

  return (
    <div
      className={`${
        isAuthView ? 'h-dvh overflow-hidden' : 'min-h-screen'
      } bg-white text-zinc-900 flex flex-col font-sans`}
    >
      {!user || isPasswordRecovery ? (
        <>
          <Navbar
            adminViewMode={adminViewMode}
            onAdminViewModeChange={setAdminViewMode}
            onOpenProfileModal={() => setShowProfileModal(true)}
          />
          <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 min-h-0 flex items-center justify-center overflow-hidden">
            <AuthScreen />
          </main>
        </>
      ) : (
        <div className="flex-1 flex flex-col lg:flex-row min-w-0">
          <WorkspaceSidebar
            activeSection={activeSection}
            onSelectSection={handleSelectSection}
            displayName={displayName}
            roleTitle={roleTitle}
            avatarUrl={displayAvatarUrl}
            onSignOut={signOut}
          />

          <main className="flex-1 min-w-0 bg-white">
            <div className="w-full max-w-[1260px] mx-auto px-5 sm:px-7 lg:px-10 py-8 sm:py-10 min-w-0 animate-in fade-in duration-200">
            {activeSection === 'home' && <HomeSection {...sharedSectionProps} />}

            {activeSection === 'work' && <WorkSection {...sharedSectionProps} />}

            {activeSection === 'notifications' && (
              <NotificationsSection {...sharedSectionProps} />
            )}

            {activeSection === 'chat' && <ChatSection {...sharedSectionProps} />}

            {activeSection === 'department' && <DepartmentSection {...sharedSectionProps} />}

            {activeSection === 'support' && (
              <SupportSection onNavigateSection={handleSelectSection} />
            )}

            {activeSection === 'training' && (
              <TrainingSectionShell
                isAdmin={isAdmin}
                isResolvingProfile={isResolvingProfile}
                adminViewMode={adminViewMode}
                onAdminViewModeChange={setAdminViewMode}
              >
                <section aria-label="Upload Corpus Archive">
                  <UploadZone onUploadSuccess={handleUploadSuccess} />
                </section>

                <section aria-label="Corpus Upload History">
                  <UploadsTable
                    adminFilterMineOnly={adminViewMode === 'mine'}
                    refreshTrigger={refreshKey}
                  />
                </section>

                <section aria-label="Live Corpus Leaderboard">
                  <CorpusLeaderboardCard
                    isAdmin={isAdmin}
                    currentUserId={user?.id ?? null}
                    currentUserName={displayName}
                    refreshTrigger={refreshKey}
                  />
                </section>

                {isAdmin && (
                  <section aria-label="Next 5000 r12.1 Mix Progress">
                    <R12MixCard refreshTrigger={refreshKey} />
                  </section>
                )}

                {isAdmin && (
                  <section aria-label="CLI and Agent Access">
                    <CliAccessCard />
                  </section>
                )}
              </TrainingSectionShell>
            )}

              {activeSection === 'agent' && (
                <AgentSection isAdmin={isAdmin} onNavigateSection={handleSelectSection} />
              )}

              {activeSection === 'feedback' && <FeedbackSection {...sharedSectionProps} />}

              {activeSection === 'account' && (
                <AccountProfileSection
                  displayName={displayName}
                  roleTitle={roleTitle}
                  avatarUrl={displayAvatarUrl}
                  userId={user?.id ?? null}
                  userEmail={user?.email ?? null}
                  isAdmin={isAdmin}
                  profile={profile}
                  metadataPhone={
                    typeof user?.user_metadata?.phone === 'string'
                      ? user.user_metadata.phone
                      : user?.phone ?? null
                  }
                  onOpenProfileModal={() => setShowProfileModal(true)}
                />
              )}
            </div>
          </main>
        </div>
      )}

      {/* Profile Settings Modal */}
      {user && !isPasswordRecovery && (
        <ProfileModal
          isOpen={showProfileModal}
          onClose={() => setShowProfileModal(false)}
          onProfileSaved={() => setRefreshKey((prev) => prev + 1)}
        />
      )}
    </div>
  );
};

export default App;
