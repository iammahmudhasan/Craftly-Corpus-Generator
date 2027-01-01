import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { isCeoPosition } from '../../lib/workspaceDepartments';
import {
  resolveWorkspaceRoleTitle,
  resolveWorkspaceSectionFromHash,
  type WorkspaceSection,
  type WorkspaceUploadSummaryRow,
} from '../../lib/workspaceNav';
import { useWorkLists } from './workLists.controller';
import { fetchWorkspaceSummaryRows } from './workspace.service';
import { canReviewWork } from './workSection.model';

/** Coordinates workspace navigation, summary sync, the work lists, and role resolution. */
export function useWorkspaceAppController() {
  const { user, profile, loading, isProfileLoading, isPasswordRecovery, verified, signOut } = useAuth();
  const open = verified && !isPasswordRecovery;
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
    if (!user || !open || isResolvingProfile) return;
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
  }, [user, open, isResolvingProfile, isAdmin, adminViewMode, refreshKey]);

  const work = useWorkLists(user && open && !isResolvingProfile ? user.id : null, reviewsUnit, refreshKey, activeSection === 'work');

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
    ...work,
    onNavigateSection: handleSelectSection,
  };

  return {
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
  };
}
