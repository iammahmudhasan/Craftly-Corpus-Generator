import React, { useEffect, useState } from 'react';
import { BootScreen, useBootPhase } from './components/BootScreen';
import { Navbar } from './components/Navbar';
import { AuthScreen } from './components/AuthScreen';
import { AccountRecoveryNotice, MfaGateScreen, MfaRetry, useMfaGate } from './features/mfa';
import { UploadZone } from './components/UploadZone';
import { UploadsTable } from './components/UploadsTable';
import { CorpusLeaderboardCard } from './components/CorpusLeaderboardCard';
import { R12MixCard } from './components/R12MixCard';
import { CliAccessCard } from './components/CliAccessCard';
import { MeetingCenter, MeetingsSection } from './features/meetings';
import { CallCenter, ChatSection, useChatKeys } from './features/chat';
import { CliAccessSection } from './features/cli';
import { ConductCard, ConductScreen, useConductGate } from './features/conduct';
import { FeedbackSection } from './features/feedback';
import { DepartmentSection } from './features/departments';
import { PeopleSection, WaitingForPosition } from './features/people';
import { useWaitingSignups } from './features/signups';
import { UploadDiagnosticsCard } from './features/uploads';
import { MyCodingTasksCard } from './features/tasks';
import { ProfileModal } from './components/ProfileModal';
import { WorkspaceSidebar } from './components/WorkspaceSidebar';
import { ExemplarLibraryCard, MyReviewFeedbackCard, ReviewSection, UploadFeedbackNotice } from './features/review';
import { AppUpdateBanner } from './features/appUpdate';
import { AccountProfileSection } from './components/AccountProfileSection';
import {
  AgentSection,
  HomeSection,
  NotificationsSection,
  SupportSection,
  TrainingSectionShell,
  WorkSection,
} from './components/WorkspaceSections';
import { useOwnLine } from './lib/live';
import { useNoZoom } from './lib/noZoom';
import { hasNoPosition, type WorkspaceSection } from './lib/workspaceNav';
import {
  MobileTabBar,
  MobileTopBar,
  ProfileHubSection,
  PromptUpdateWatcher,
  useWorkspaceAppController,
  type WorkNavTabId,
} from './features/workspace';

export const App: React.FC = () => {
  const {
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
  } = useWorkspaceAppController();
  const signups = useWaitingSignups(isAdmin);
  useNoZoom(activeSection === 'chat' || activeSection === 'meetings');
  // Home opens Work on a certain tab; every other way in starts at the first one.
  const [workTab, setWorkTab] = useState<WorkNavTabId>();
  useEffect(() => {
    if (activeSection !== 'work') setWorkTab(undefined);
  }, [activeSection]);
  const openSection = (section: WorkspaceSection, tab?: WorkNavTabId) => {
    setWorkTab(tab);
    handleSelectSection(section);
    window.scrollTo(0, 0);
  };

  const mfa = useMfaGate(user?.id ?? null, isPasswordRecovery, !isResolvingProfile);
  const conduct = useConductGate(user?.id ?? null, !isPasswordRecovery && !mfa.loading && !mfa.failed && mfa.gate === 'none');
  // Only with the workspace open: signed in, second step done, conduct signed.
  const insideId = user && !isPasswordRecovery && !mfa.loading && mfa.gate === 'none' && !conduct.loading && !conduct.failed && !conduct.mustSign ? user.id : null;
  useOwnLine(insideId);
  useChatKeys(insideId);
  const booting = loading || mfa.loading || conduct.loading;
  const bootPhase = useBootPhase(booting);
  if (booting || bootPhase === 'show') {
    return <BootScreen />;
  }
  if (mfa.failed) {
    return <MfaRetry message={mfa.failed} onRetry={() => void mfa.refresh()} onSignOut={signOut} />;
  }
  if (mfa.gate !== 'none') {
    return <MfaGateScreen gate={mfa.gate} factorId={mfa.factorId} email={user?.email ?? null} onDone={mfa.refresh} onSignOut={signOut} />;
  }

  if (conduct.failed) {
    return <MfaRetry message={conduct.failed} onRetry={() => void conduct.refresh()} onSignOut={signOut} />;
  }
  if (user && conduct.mustSign && conduct.status) {
    return <ConductScreen userId={user.id} status={conduct.status} onSigned={conduct.refresh} onLeave={signOut} />;
  }

  const isAuthView = !user || isPasswordRecovery;

  return (
    <div
      className={`${
        isAuthView ? 'h-dvh overflow-hidden' : 'min-h-screen'
      } bg-white text-zinc-900 flex flex-col font-sans`}
    >
      {bootPhase === 'leaving' && <BootScreen leaving />}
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
          <PromptUpdateWatcher />
          <AppUpdateBanner />
          <WorkspaceSidebar
            activeSection={activeSection}
            onSelectSection={handleSelectSection}
            displayName={displayName}
            roleTitle={roleTitle}
            avatarUrl={displayAvatarUrl}
            isAdmin={isAdmin}
            waitingSignups={signups.count}
          />
          <MobileTopBar activeSection={activeSection} onSelectSection={handleSelectSection} />

          <main className="flex-1 min-w-0 bg-white">
            <div className="w-full max-w-[1260px] mx-auto px-4 sm:px-7 lg:px-10 pt-6 pb-[calc(env(safe-area-inset-bottom)+6rem)] sm:pt-8 lg:py-10 min-w-0 animate-in fade-in duration-200">
              <AccountRecoveryNotice />
              {activeSection === 'menu' && (
                <ProfileHubSection
                  displayName={displayName}
                  roleTitle={roleTitle}
                  email={user?.email ?? null}
                  avatarUrl={displayAvatarUrl}
                  isAdmin={isAdmin}
                  waitingSignups={signups.count}
                  onSelectSection={handleSelectSection}
                  onEditProfile={() => setShowProfileModal(true)}
                  onSignOut={signOut}
                />
              )}

              {activeSection === 'home' && !isResolvingProfile && hasNoPosition(profile?.position_title) && <WaitingForPosition onChoose={() => handleSelectSection('department')} />}
              {activeSection === 'home' && <HomeSection {...sharedSectionProps} waitingSignups={signups.count} onOpen={openSection} />}

              {activeSection === 'work' && <WorkSection {...sharedSectionProps} firstTab={workTab} />}

              {activeSection === 'notifications' && (
                <NotificationsSection {...sharedSectionProps} />
              )}

              {activeSection === 'chat' && <ChatSection self={{ id: user.id, name: displayName, title: roleTitle, avatarUrl: displayAvatarUrl ?? null }} />}

              {activeSection === 'meetings' && <MeetingsSection self={{ name: displayName, avatarUrl: displayAvatarUrl ?? null }} />}

              {activeSection === 'department' && <DepartmentSection userId={user.id} onOpenPeople={() => handleSelectSection('people')} />}

              {activeSection === 'people' && <PeopleSection userId={user.id} signups={signups} />}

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
                  <UploadFeedbackNotice />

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

                  <MyReviewFeedbackCard />

                  <MyCodingTasksCard />

                  <ExemplarLibraryCard />

                  {isAdmin && adminViewMode !== 'mine' && (
                    <section aria-label="Live Upload Failure Diagnostics">
                      <UploadDiagnosticsCard
                        isAdmin={isAdmin}
                        userId={user?.id ?? null}
                        refreshTrigger={refreshKey}
                      />
                    </section>
                  )}

                  {isAdmin && (
                    <section aria-label="Next 5000 r12.1 Mix Progress">
                      <R12MixCard refreshTrigger={refreshKey} />
                    </section>
                  )}
                </TrainingSectionShell>
              )}

              {activeSection === 'review' && <ReviewSection isAdmin={isAdmin} />}

              {activeSection === 'agent' && (
                <AgentSection isAdmin={isAdmin} onNavigateSection={handleSelectSection} />
              )}

              {activeSection === 'developer' && (
                <CliAccessSection isAdmin={isAdmin}>
                  <CliAccessCard />
                </CliAccessSection>
              )}

              {activeSection === 'feedback' && <FeedbackSection userId={user.id} canDecide={isAdmin} />}

              {activeSection === 'account' && (
                <AccountProfileSection
                  displayName={displayName}
                  roleTitle={roleTitle}
                  avatarUrl={displayAvatarUrl}
                  userId={user?.id ?? null}
                  userEmail={user?.email ?? null}
                  profile={profile}
                  metadataPhone={
                    typeof user?.user_metadata?.phone === 'string'
                      ? user.user_metadata.phone
                      : user?.phone ?? null
                  }
                  onOpenProfileModal={() => setShowProfileModal(true)}
                  onSignOut={signOut}
                  onOpenDepartment={() => handleSelectSection('department')}
                />
              )}
              {activeSection === 'account' && <ConductCard />}
            </div>
          </main>
          <CallCenter userId={user.id} />
          <MeetingCenter />
          <MobileTabBar
            activeSection={activeSection}
            onSelectSection={handleSelectSection}
            displayName={displayName}
            avatarUrl={displayAvatarUrl}
          />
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
