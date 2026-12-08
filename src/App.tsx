import React, { useState } from 'react';
import { useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { AuthScreen } from './components/AuthScreen';
import { UploadZone } from './components/UploadZone';
import { UploadsTable } from './components/UploadsTable';
import { CliAccessCard } from './components/CliAccessCard';
import { ProfileModal } from './components/ProfileModal';
import { UserAvatar } from './components/UserAvatar';
import { 
  Loader2,
  Download,
  Camera
} from 'lucide-react';

export const App: React.FC = () => {
  const { user, profile, loading, isProfileLoading, isPasswordRecovery } = useAuth();
  const isResolvingProfile = isProfileLoading && !profile;
  const isAdmin = !isResolvingProfile && String(profile?.role || '').trim().toLowerCase() === 'admin';
  
  const [adminViewMode, setAdminViewMode] = useState<'all' | 'mine'>('all');
  const [refreshKey, setRefreshKey] = useState(0);
  const [showProfileModal, setShowProfileModal] = useState(false);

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
        className={`flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 ${
          isAuthView
            ? 'min-h-0 flex items-center justify-center overflow-hidden'
            : 'py-8'
        }`}
      >
        {!user || isPasswordRecovery ? (
          <AuthScreen />
        ) : (
          <div className="space-y-7 animate-in fade-in duration-200">
            {/* Authenticated Top-Right Utility Corner */}
            <div className="flex justify-end -mb-3">
              <a
                href="/Craftly-Alphabet-R11.4-Corpus-Generator-Prompt-V22.md"
                download="Craftly-Alphabet-R11.4-Corpus-Generator-Prompt-V22.md"
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-white border border-zinc-300 hover:border-black hover:bg-zinc-50 text-xs font-medium text-black shadow-xs transition-colors whitespace-nowrap"
                title="Download Craftly-Alphabet-R11.4-Corpus-Generator-Prompt-V22.md"
              >
                <Download className="w-3.5 h-3.5 text-black shrink-0" />
                <span>Prompt V22 (.md)</span>
              </a>
            </div>

            {/* Contributor / Admin Status Hero */}
            <div className="p-6 rounded-xl bg-[#FAFAFA] border border-zinc-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start sm:items-center gap-4 min-w-0">
                <button
                  type="button"
                  onClick={() => setShowProfileModal(true)}
                  disabled={isResolvingProfile}
                  title="Edit profile picture & display name"
                  aria-label="Edit profile picture and display name"
                  className="relative group shrink-0 rounded-full focus:outline-none focus:ring-2 focus:ring-black focus:ring-offset-2 disabled:opacity-60"
                >
                  <UserAvatar
                    name={profile?.full_name || user.email}
                    avatarUrl={profile?.avatar_url}
                    size="lg"
                  />
                  <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-black text-white border-2 border-[#FAFAFA] flex items-center justify-center opacity-90 group-hover:scale-105 transition-transform">
                    <Camera className="w-2.5 h-2.5" />
                  </span>
                </button>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-xl sm:text-2xl font-bold tracking-tight text-black truncate max-w-xl">
                      {isResolvingProfile
                        ? 'Welcome back'
                        : `Welcome back, ${profile?.full_name || user.email?.split('@')[0] || 'Member'}`}
                    </span>
                    {isResolvingProfile ? (
                      <span className="px-2.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider bg-zinc-100 text-zinc-500 border border-zinc-200 shrink-0 whitespace-nowrap animate-pulse">
                        ...
                      </span>
                    ) : isAdmin ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider bg-black text-white shrink-0 whitespace-nowrap">
                        Admin Mode
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider bg-white text-black border border-zinc-300 shrink-0 whitespace-nowrap">
                        Contributor
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-600 mt-1 max-w-2xl leading-relaxed">
                    {isResolvingProfile
                      ? 'Syncing workspace permissions...'
                      : isAdmin
                      ? 'You have administrative oversight to monitor all contributor corpus archives, review queue health, and download ZIPs.'
                      : 'Upload your corpus.zip directly. Files are strictly organized into your isolated storage path under multi-tenant RLS.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowProfileModal(true)}
                disabled={isResolvingProfile}
                className="self-start sm:self-center inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-xs font-medium text-black transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Edit Profile</span>
              </button>
            </div>

            {/* Section 1: Frictionless Upload Zone */}
            <section aria-label="Upload Corpus Archive">
              <UploadZone onUploadSuccess={handleUploadSuccess} />
            </section>

            {/* Section 2: Upload History & Admin Table */}
            <section aria-label="Corpus Upload History">
              <UploadsTable 
                adminFilterMineOnly={adminViewMode === 'mine'} 
                refreshTrigger={refreshKey}
              />
            </section>

            {/* Section 3: Admin-Only CLI & Agent Access */}
            {isAdmin && (
              <section aria-label="CLI and Agent Access">
                <CliAccessCard />
              </section>
            )}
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
