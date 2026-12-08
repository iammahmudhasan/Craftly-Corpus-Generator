import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { AuthScreen } from './components/AuthScreen';
import { UploadZone } from './components/UploadZone';
import { UploadsTable } from './components/UploadsTable';
import { CliAccessCard } from './components/CliAccessCard';
import { ProfileModal } from './components/ProfileModal';
import { WorkspaceSidebar } from './components/WorkspaceSidebar';
import {
  AttendanceSection,
  HomeSection,
  PerformanceSection,
  TasksSection,
} from './components/WorkspaceSections';
import {
  resolveWorkspaceSectionFromHash,
  type WorkspaceSection,
  type WorkspaceUploadSummaryRow,
} from './lib/workspaceNav';
import { supabase } from './lib/supabase';
import { Loader2 } from 'lucide-react';

export const App: React.FC = () => {
  const { user, profile, loading, isProfileLoading, isPasswordRecovery } = useAuth();
  const isResolvingProfile = isProfileLoading && !profile;
  const isAdmin = !isResolvingProfile && String(profile?.role || '').trim().toLowerCase() === 'admin';

  const [adminViewMode, setAdminViewMode] = useState<'all' | 'mine'>('all');
  const [refreshKey, setRefreshKey] = useState(0);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [activeSection, setActiveSection] = useState<WorkspaceSection>(() =>
    typeof window !== 'undefined' ? resolveWorkspaceSectionFromHash(window.location.hash) : 'home'
  );
  const [summaryRows, setSummaryRows] = useState<WorkspaceUploadSummaryRow[]>([]);
  const [summaryTotalCount, setSummaryTotalCount] = useState(0);
  const [summaryLoading, setSummaryLoading] = useState(false);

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
            { count: 'exact' }
          )
          .eq('is_trashed', false)
          .neq('status', 'failed')
          .order('created_at', { ascending: false })
          .limit(250);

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

  return (
    <div
      className={`${
        isAuthView ? 'h-dvh overflow-hidden' : 'min-h-screen'
      } bg-white text-zinc-900 flex flex-col font-sans`}
    >
      {/* Top Navigation Bar */}
      <Navbar
        adminViewMode={adminViewMode}
        onAdminViewModeChange={setAdminViewMode}
        onOpenProfileModal={() => setShowProfileModal(true)}
      />

      {/* Main Content Area */}
      <main
        className={`flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 ${
          isAuthView
            ? 'min-h-0 flex items-center justify-center overflow-hidden'
            : 'py-6 lg:py-8'
        }`}
      >
        {!user || isPasswordRecovery ? (
          <AuthScreen />
        ) : (
          <div className="flex flex-col lg:flex-row lg:items-start gap-6 min-w-0 animate-in fade-in duration-200">
            <WorkspaceSidebar
              activeSection={activeSection}
              onSelectSection={handleSelectSection}
              isAdmin={isAdmin}
              isResolvingProfile={isResolvingProfile}
            />

            <div className="flex-1 min-w-0">
              {activeSection === 'home' && (
                <HomeSection
                  rows={summaryRows}
                  totalCount={summaryTotalCount}
                  loading={summaryLoading}
                  isAdmin={isAdmin}
                  isResolvingProfile={isResolvingProfile}
                  adminFilterMineOnly={adminViewMode === 'mine'}
                  displayName={displayName}
                  onNavigateSection={handleSelectSection}
                />
              )}

              {activeSection === 'attendance' && (
                <AttendanceSection
                  rows={summaryRows}
                  totalCount={summaryTotalCount}
                  loading={summaryLoading}
                  isAdmin={isAdmin}
                  isResolvingProfile={isResolvingProfile}
                  adminFilterMineOnly={adminViewMode === 'mine'}
                  displayName={displayName}
                  onNavigateSection={handleSelectSection}
                />
              )}

              {activeSection === 'tasks' && (
                <TasksSection
                  rows={summaryRows}
                  totalCount={summaryTotalCount}
                  loading={summaryLoading}
                  isAdmin={isAdmin}
                  isResolvingProfile={isResolvingProfile}
                  adminFilterMineOnly={adminViewMode === 'mine'}
                  displayName={displayName}
                  onNavigateSection={handleSelectSection}
                />
              )}

              {activeSection === 'performance' && (
                <PerformanceSection
                  rows={summaryRows}
                  totalCount={summaryTotalCount}
                  loading={summaryLoading}
                  isAdmin={isAdmin}
                  isResolvingProfile={isResolvingProfile}
                  adminFilterMineOnly={adminViewMode === 'mine'}
                  displayName={displayName}
                  onNavigateSection={handleSelectSection}
                />
              )}

              {activeSection === 'corpus' && (
                <div className="space-y-7 min-w-0">
                  <section aria-label="Upload Corpus Archive">
                    <UploadZone onUploadSuccess={handleUploadSuccess} />
                  </section>

                  <section aria-label="Corpus Upload History">
                    <UploadsTable
                      adminFilterMineOnly={adminViewMode === 'mine'}
                      refreshTrigger={refreshKey}
                    />
                  </section>

                  {isAdmin && (
                    <section aria-label="CLI and Agent Access">
                      <CliAccessCard />
                    </section>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Footer (Dashboard only — hidden on login/recovery page) */}
      {user && !isPasswordRecovery && (
        <footer className="border-t border-zinc-200 bg-white py-6 text-center text-xs text-zinc-500">
          <p className="flex items-center justify-center space-x-1.5">
            <span className="font-pacifico text-black text-sm select-none">Craftly</span>
            <span>• From Bangladesh, For the world</span>
          </p>
        </footer>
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
