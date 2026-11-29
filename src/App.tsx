import React, { useState } from 'react';
import { useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { AuthScreen } from './components/AuthScreen';
import { UploadZone } from './components/UploadZone';
import { UploadsTable } from './components/UploadsTable';
import { ConfigBanner } from './components/ConfigBanner';
import { SchemaModal } from './components/SchemaModal';
import { 
  Sparkles, 
  Shield, 
  HardDrive,
  Cpu,
  Lock
} from 'lucide-react';

export const App: React.FC = () => {
  const { user, profile, role, loading } = useAuth();
  
  const [adminViewMode, setAdminViewMode] = useState<'all' | 'mine'>('all');
  const [isSchemaModalOpen, setIsSchemaModalOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const handleUploadSuccess = () => {
    // Trigger table refresh
    setRefreshKey((prev) => prev + 1);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#090d16] flex flex-col items-center justify-center space-y-4">
        <div className="h-12 w-12 rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-500 flex items-center justify-center animate-pulse">
          <Sparkles className="w-6 h-6 text-zinc-950 font-black" />
        </div>
        <p className="text-xs font-mono text-zinc-400 tracking-wider">
          INITIALIZING SESSION & RLS BOUNDARIES...
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#090d16] text-zinc-100 flex flex-col font-sans">
      {/* Configuration notice if env is missing */}
      <ConfigBanner onOpenSchemaModal={() => setIsSchemaModalOpen(true)} />

      {/* Top Navigation Bar */}
      <Navbar
        adminViewMode={adminViewMode}
        onAdminViewModeChange={setAdminViewMode}
        onOpenSchemaModal={() => setIsSchemaModalOpen(true)}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {!user ? (
          <AuthScreen onOpenSchemaModal={() => setIsSchemaModalOpen(true)} />
        ) : (
          <div className="space-y-8 animate-in fade-in duration-300">
            {/* Contributor / Admin Status Hero */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-2xl bg-gradient-to-r from-zinc-900 via-zinc-900/90 to-zinc-950 border border-zinc-800 shadow-xl">
              <div>
                <div className="flex items-center space-x-2.5">
                  <span className="text-xl sm:text-2xl font-black tracking-tight text-white">
                    Welcome back, {profile?.full_name || user.email?.split('@')[0]}
                  </span>
                  {role === 'admin' ? (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      Admin Mode
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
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
              <div className="flex items-center space-x-3 p-3 rounded-xl bg-zinc-950/80 border border-zinc-800 shrink-0">
                <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="text-left font-mono text-[11px]">
                  <div className="text-zinc-200 font-semibold">Bucket: corpus-archives</div>
                  <div className="text-zinc-500">Storage RLS: auth.uid() Isolated</div>
                </div>
              </div>
            </div>

            {/* Quick Metrics Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800/80">
                <div className="flex items-center space-x-2 text-zinc-400 text-xs mb-1">
                  <HardDrive className="w-4 h-4 text-emerald-400" />
                  <span>Bucket Policy</span>
                </div>
                <div className="text-base font-bold text-white font-mono">
                  Private (corpus-archives)
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  60s Cryptographic Signed URLs
                </div>
              </div>

              <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800/80">
                <div className="flex items-center space-x-2 text-zinc-400 text-xs mb-1">
                  <Cpu className="w-4 h-4 text-teal-400" />
                  <span>Ingest Target</span>
                </div>
                <div className="text-base font-bold text-white font-mono">
                  public.corpus_uploads
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  Auto batch_id UUID Generation
                </div>
              </div>

              <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800/80">
                <div className="flex items-center space-x-2 text-zinc-400 text-xs mb-1">
                  <Shield className="w-4 h-4 text-indigo-400" />
                  <span>Your Role</span>
                </div>
                <div className="text-base font-bold text-white font-mono capitalize">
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
      <footer className="border-t border-zinc-900 py-6 text-center text-xs text-zinc-600">
        <p>Craftly Corpus Generator • Supabase Auth, Storage & RLS Ingestion</p>
      </footer>

      {/* Supabase SQL Schema Modal */}
      <SchemaModal
        isOpen={isSchemaModalOpen}
        onClose={() => setIsSchemaModalOpen(false)}
      />
    </div>
  );
};
export default App;
