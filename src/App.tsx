import React, { useEffect, useState } from 'react';
import { useBootScreen } from './features/boot';
import { AccountRecoveryNotice, MfaRetry, useMfaGate } from './features/mfa';
import { useConductGate } from './features/conduct';
import { useDeviceSeen } from './features/devices';
import { useWaitingSignups } from './features/signups';
import { ConfirmHost } from './components/ConfirmHost';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WorkspaceSidebar } from './components/WorkspaceSidebar';
import { useAppUpdate } from './features/appUpdate';
import { preloadLater } from './lib/lazyPage';
import { useOwnLine } from './lib/live';
import { useSharedComputer } from './lib/useSharedComputer';
import { useNoZoom } from './lib/noZoom';
import { hasNoPosition, isConnectAddress, type WorkspaceSection } from './lib/workspaceNav';
import {
  MobileTabBar,
  MobileTopBar,
  ProfileHubSection,
  PromptUpdateWatcher,
  useWorkspaceAppController,
  type WorkNavTabId,
} from './features/workspace';
import * as Page from './pages';

export const App: React.FC = () => {
  const {
    user,
    verified,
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

  useDeviceSeen(verified && user ? user.id : null);
  useSharedComputer(user?.id ?? null, loading);
  const mfa = useMfaGate(user?.id ?? null, isPasswordRecovery, !isResolvingProfile);
  const conduct = useConductGate(user?.id ?? null, verified, !isPasswordRecovery && !mfa.loading && !mfa.failed && mfa.gate === 'none');
  // Only with the workspace open: signed in, second step done, conduct signed.
  const insideId = user && !isPasswordRecovery && !mfa.loading && mfa.gate === 'none' && !conduct.loading && !conduct.failed && !conduct.mustSign ? user.id : null;
  useOwnLine(insideId);
  const inside = insideId !== null;
  const signups = useWaitingSignups(isAdmin ? insideId : null);
  useEffect(() => (inside ? preloadLater(Page.LATER) : undefined), [inside]);
  const [partHere, setPartHere] = useState(false);
  useEffect(() => void Page.firstPart.finally(() => setPartHere(true)), []);
  const booting = loading || mfa.loading || conduct.loading || !partHere;
  useBootScreen(booting);
  // Not between two sign-in steps: a new load there would throw away the key somebody is typing in.
  useAppUpdate(inside || (!user && !booting && !isPasswordRecovery));
  if (booting) return null;
  if (mfa.failed) {
    return <MfaRetry message={mfa.failed} onRetry={() => void mfa.refresh()} onSignOut={signOut} />;
  }
  if (mfa.gate !== 'none') {
    return <Page.MfaGateScreen gate={mfa.gate} factorId={mfa.factorId} email={user?.email ?? null} onDone={mfa.refresh} onSignOut={signOut} />;
  }

  if (conduct.failed) {
    return <MfaRetry message={conduct.failed} onRetry={() => void conduct.refresh()} onSignOut={signOut} />;
  }
  if (user && conduct.mustSign && conduct.status) {
    return <Page.ConductScreen userId={user.id} status={conduct.status} onSigned={conduct.refresh} onLeave={signOut} />;
  }

  if (inside && isConnectAddress()) {
    return (
      <>
        <Page.ConnectPage search={window.location.search} name={displayName} email={user?.email ?? null} onSignOut={signOut} />
        <ConfirmHost />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-white text-zinc-900 flex flex-col font-sans">
      {!user || isPasswordRecovery ? (
        <Page.SignedOut />
      ) : (
        <div className="flex-1 flex flex-col lg:flex-row min-w-0">
          <PromptUpdateWatcher />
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
              <ErrorBoundary part="page" resetKey={activeSection}>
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

              {activeSection === 'home' && !isResolvingProfile && hasNoPosition(profile?.position_title) && <Page.WaitingForPosition userId={user.id} onChoose={() => handleSelectSection('department')} />}
              {activeSection === 'home' && <Page.HomePage {...sharedSectionProps} waitingSignups={signups.known ? signups.count : null} onOpen={openSection} />}

              {activeSection === 'work' && <Page.WorkPage {...sharedSectionProps} firstTab={workTab} />}

              {activeSection === 'notifications' && (
                <Page.NotificationsPage {...sharedSectionProps} />
              )}

              {activeSection === 'chat' && <Page.ChatPage self={{ id: user.id, name: displayName, title: roleTitle, avatarUrl: displayAvatarUrl ?? null }} />}

              {activeSection === 'meetings' && <Page.MeetingsPage self={{ name: displayName, avatarUrl: displayAvatarUrl ?? null }} />}

              {activeSection === 'department' && <Page.DepartmentPage userId={user.id} onOpenPeople={() => handleSelectSection('people')} />}

              {activeSection === 'people' && <Page.PeoplePage userId={user.id} signups={signups} />}

              {activeSection === 'support' && (
                <Page.SupportPage onNavigateSection={handleSelectSection} />
              )}

              {activeSection === 'training' && (
                <Page.TrainingPage
                  isAdmin={isAdmin}
                  isResolvingProfile={isResolvingProfile}
                  adminViewMode={adminViewMode}
                  onAdminViewModeChange={setAdminViewMode}
                  refreshKey={refreshKey}
                  onUploadSuccess={handleUploadSuccess}
                  userId={user.id}
                  displayName={displayName}
                />
              )}

              {activeSection === 'review' && <Page.ReviewPage isAdmin={isAdmin} />}

              {activeSection === 'agent' && (
                <Page.AgentPage isAdmin={isAdmin} onNavigateSection={handleSelectSection} />
              )}

              {activeSection === 'developer' && (
                <Page.DeveloperPage isAdmin={isAdmin} />
              )}

              {activeSection === 'feedback' && <Page.FeedbackPage userId={user.id} canDecide={isAdmin} />}

              {activeSection === 'account' && (
                <Page.AccountPage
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
              </ErrorBoundary>
            </div>
          </main>
          <ErrorBoundary part="quiet"><Page.LiveCenter userId={user.id} /></ErrorBoundary>
          <ConfirmHost />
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
        <Page.ProfileModal
          isOpen={showProfileModal}
          onClose={() => setShowProfileModal(false)}
          onProfileSaved={() => setRefreshKey((prev) => prev + 1)}
        />
      )}
    </div>
  );
};

export default App;
