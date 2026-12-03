import React, { useState } from 'react';
import { useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { AuthScreen } from './components/AuthScreen';
import { UploadZone } from './components/UploadZone';
import { UploadsTable } from './components/UploadsTable';
import { CliAccessCard } from './components/CliAccessCard';
import { 
  Shield, 
  HardDrive,
  Cpu,
  Lock,
  Loader2,
  Download
} from 'lucide-react';

export const App: React.FC = () => {
  const { user, profile, loading, isProfileLoading } = useAuth();
  const isResolvingProfile = isProfileLoading && !profile;
  const isAdmin = !isResolvingProfile && String(profile?.role || '').trim().toLowerCase() === 'admin';
  const normalizedRole = isAdmin ? 'admin' : 'contributor';
  
  const [adminViewMode, setAdminViewMode] = useState<'all' | 'mine'>('all');
  const [refreshKey, setRefreshKey] = useState(0);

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

  return (
    <div className="min-h-screen bg-white text-zinc-900 flex flex-col font-sans">
      {/* Top Navigation Bar */}
      <Navbar
        adminViewMode={adminViewMode}
        onAdminViewModeChange={setAdminViewMode}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {!user ? (
          <AuthScreen />
        ) : (
          <div className="space-y-7 animate-in fade-in duration-200">
            {/* Authenticated Top-Right Utility Corner */}
            <div className="flex justify-end -mb-3">
              <a
                href="/Craftly-Alphabet-R11.2-Corpus-Generator-Prompt-V21.md"
                download="Craftly-Alphabet-R11.2-Corpus-Generator-Prompt-V21.md"
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-white border border-zinc-300 hover:border-black hover:bg-zinc-50 text-xs font-medium text-black shadow-xs transition-colors whitespace-nowrap"
                title="Download Craftly-Alphabet-R11.2-Corpus-Generator-Prompt-V21.md"
              >
                <Download className="w-3.5 h-3.5 text-black shrink-0" />
                <span>Prompt V21 (.md)</span>
              </a>
            </div>

            {/* Contributor / Admin Status Hero */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-xl bg-[#FAFAFA] border border-zinc-200 shadow-sm">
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

              {/* RLS Security Pill */}
              <div className="flex items-center space-x-3 p-3 rounded-lg bg-white border border-zinc-200 shrink-0 whitespace-nowrap shadow-xs">
                <div className="p-2 rounded-md bg-zinc-100 text-black border border-zinc-200 shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="text-left font-mono text-[11px] min-w-0">
                  <div className="text-black font-semibold truncate">Bucket: corpus-archives</div>
                  <div className="text-zinc-500 truncate">Storage RLS: auth.uid() Isolated</div>
                </div>
              </div>
            </div>

            {/* Quick Metrics Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-white border border-zinc-200 shadow-sm min-w-0">
                <div className="flex items-center space-x-2 text-zinc-600 text-xs mb-1">
                  <HardDrive className="w-3.5 h-3.5 text-black shrink-0" />
                  <span className="truncate">Bucket Policy</span>
                </div>
                <div className="text-sm font-bold text-black font-mono truncate">
                  Private (corpus-archives)
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5 truncate">
                  60s Cryptographic Signed URLs
                </div>
              </div>

              <div className="p-4 rounded-xl bg-white border border-zinc-200 shadow-sm min-w-0">
                <div className="flex items-center space-x-2 text-zinc-600 text-xs mb-1">
                  <Cpu className="w-3.5 h-3.5 text-black shrink-0" />
                  <span className="truncate">Ingest Target</span>
                </div>
                <div className="text-sm font-bold text-black font-mono truncate">
                  public.corpus_uploads
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5 truncate">
                  Auto batch_id UUID Generation
                </div>
              </div>

              <div className="p-4 rounded-xl bg-white border border-zinc-200 shadow-sm min-w-0">
                <div className="flex items-center space-x-2 text-zinc-600 text-xs mb-1">
                  <Shield className="w-3.5 h-3.5 text-black shrink-0" />
                  <span className="truncate">Your Role</span>
                </div>
                <div className="text-sm font-bold text-black font-mono capitalize truncate">
                  {isResolvingProfile ? '...' : `${normalizedRole} Access`}
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5 truncate">
                  {isResolvingProfile
                    ? 'Syncing role permissions'
                    : isAdmin
                    ? 'Cross-contributor download'
                    : 'Self-upload & isolated download'}
                </div>
              </div>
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

      {/* Footer */}
      <footer className="border-t border-zinc-200 bg-white py-6 text-center text-xs text-zinc-500">
        <p className="flex items-center justify-center space-x-1.5">
          <span className="font-pacifico text-black text-sm select-none">Craftly</span>
          <span>• From Bangladesh, for the world</span>
        </p>
      </footer>
    </div>
  );
};

export default App;
