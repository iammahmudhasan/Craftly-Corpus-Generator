import React, { useState } from 'react';
import { useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { AuthScreen } from './components/AuthScreen';
import { UploadZone } from './components/UploadZone';
import { UploadsTable } from './components/UploadsTable';
import { 
  Shield, 
  HardDrive,
  Cpu,
  Lock,
  Loader2
} from 'lucide-react';

export const App: React.FC = () => {
  const { user, profile, role, loading } = useAuth();
  
  const [adminViewMode, setAdminViewMode] = useState<'all' | 'mine'>('all');
  const [refreshKey, setRefreshKey] = useState(0);

  const handleUploadSuccess = () => {
    setRefreshKey((prev) => prev + 1);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center space-y-4">
        <div className="h-12 w-12 rounded-xl bg-black border border-zinc-800 flex items-center justify-center shadow-2xl p-1">
          <img src="/craftly-logo.png" alt="Craftly" className="w-full h-full object-contain" />
        </div>
        <div className="flex items-center space-x-2 text-xs font-mono text-zinc-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
          <span>INITIALIZING SESSION...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-zinc-100 flex flex-col font-sans">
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
            {/* Contributor / Admin Status Hero */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-xl bg-[#0a0a0a] border border-[#262626] shadow-xl">
              <div>
                <div className="flex items-center space-x-2.5">
                  <span className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                    Welcome back, {profile?.full_name || user.email?.split('@')[0]}
                  </span>
                  {role === 'admin' ? (
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider bg-white text-black">
                      Admin Mode
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider bg-[#18181b] text-zinc-300 border border-zinc-700">
                      Contributor
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-400 mt-1 max-w-2xl leading-relaxed">
                  {role === 'admin'
                    ? 'You have administrative oversight to monitor all contributor corpus archives, review queue health, and download ZIPs.'
                    : 'Upload your corpus.zip directly. Files are strictly organized into your isolated storage path under multi-tenant RLS.'}
                </p>
              </div>

              {/* RLS Security Pill */}
              <div className="flex items-center space-x-3 p-3 rounded-lg bg-[#121212] border border-[#262626] shrink-0">
                <div className="p-2 rounded-md bg-[#18181b] text-white border border-zinc-800">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="text-left font-mono text-[11px]">
                  <div className="text-white font-semibold">Bucket: corpus-archives</div>
                  <div className="text-zinc-500">Storage RLS: auth.uid() Isolated</div>
                </div>
              </div>
            </div>

            {/* Quick Metrics Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-[#0a0a0a] border border-[#262626]">
                <div className="flex items-center space-x-2 text-zinc-400 text-xs mb-1">
                  <HardDrive className="w-3.5 h-3.5 text-zinc-300" />
                  <span>Bucket Policy</span>
                </div>
                <div className="text-sm font-bold text-white font-mono">
                  Private (corpus-archives)
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  60s Cryptographic Signed URLs
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#0a0a0a] border border-[#262626]">
                <div className="flex items-center space-x-2 text-zinc-400 text-xs mb-1">
                  <Cpu className="w-3.5 h-3.5 text-zinc-300" />
                  <span>Ingest Target</span>
                </div>
                <div className="text-sm font-bold text-white font-mono">
                  public.corpus_uploads
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  Auto batch_id UUID Generation
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#0a0a0a] border border-[#262626]">
                <div className="flex items-center space-x-2 text-zinc-400 text-xs mb-1">
                  <Shield className="w-3.5 h-3.5 text-zinc-300" />
                  <span>Your Role</span>
                </div>
                <div className="text-sm font-bold text-white font-mono capitalize">
                  {role} Access
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  {role === 'admin' ? 'Cross-contributor download' : 'Self-upload & isolated download'}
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
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-[#262626] py-6 text-center text-xs text-zinc-500">
        <p className="flex items-center justify-center space-x-1.5">
          <span className="font-pacifico text-zinc-300 text-sm">Craftly</span>
          <span>• Ingest Pipeline & Storage RLS</span>
        </p>
      </footer>
    </div>
  );
};

export default App;
