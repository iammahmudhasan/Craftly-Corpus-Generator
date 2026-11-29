import React from 'react';
import { useAuth } from '../context/AuthContext';
import { 
  LogOut, 
  Shield, 
  User, 
  Database, 
  Sparkles
} from 'lucide-react';

interface NavbarProps {
  adminViewMode?: 'all' | 'mine';
  onAdminViewModeChange?: (mode: 'all' | 'mine') => void;
  onOpenSchemaModal?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  adminViewMode = 'all',
  onAdminViewModeChange,
  onOpenSchemaModal,
}) => {
  const { user, profile, role, signOut, isConfigured } = useAuth();

  const displayName = profile?.full_name || user?.email?.split('@')[0] || 'User';
  const displayEmail = user?.email || profile?.email || '';
  const isAdmin = role === 'admin';

  return (
    <header className="sticky top-0 z-40 w-full border-b border-zinc-800 bg-[#090d16]/90 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        {/* Brand / Logo */}
        <div className="flex items-center space-x-3">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 flex items-center justify-center shadow-lg shadow-emerald-500/20 border border-emerald-400/30">
            <Sparkles className="w-5 h-5 text-zinc-950 font-bold" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-extrabold text-lg tracking-tight text-white">
                Craftly
              </span>
              <span className="text-xs px-2 py-0.5 rounded-full font-mono font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                Corpus Gen
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 tracking-wide font-medium">
              High-throughput dataset archive ingest
            </p>
          </div>
        </div>

        {/* Right side controls */}
        <div className="flex items-center space-x-3 sm:space-x-4">
          {/* Supabase Schema quick-link button */}
          {onOpenSchemaModal && (
            <button
              onClick={onOpenSchemaModal}
              className="hidden md:inline-flex items-center space-x-1.5 text-xs font-medium text-zinc-300 hover:text-white px-2.5 py-1.5 rounded-lg border border-zinc-700/60 hover:border-zinc-500 bg-zinc-900/60 transition-colors"
              title="View Supabase SQL Schema & RLS"
            >
              <Database className="w-3.5 h-3.5 text-emerald-400" />
              <span>SQL Schema</span>
            </button>
          )}

          {/* Admin toggle between All vs My Uploads */}
          {isAdmin && onAdminViewModeChange && (
            <div className="hidden sm:flex items-center p-1 bg-zinc-900/80 rounded-lg border border-zinc-800 text-xs">
              <button
                onClick={() => onAdminViewModeChange('all')}
                className={`px-2.5 py-1 rounded-md font-medium transition-all ${
                  adminViewMode === 'all'
                    ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                All Uploads
              </button>
              <button
                onClick={() => onAdminViewModeChange('mine')}
                className={`px-2.5 py-1 rounded-md font-medium transition-all ${
                  adminViewMode === 'mine'
                    ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                My Uploads
              </button>
            </div>
          )}

          {/* Connection status indicator */}
          <div 
            className="flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-mono border"
            style={{
              backgroundColor: isConfigured ? 'rgba(16, 185, 129, 0.08)' : 'rgba(239, 68, 68, 0.08)',
              borderColor: isConfigured ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)',
              color: isConfigured ? '#34d399' : '#f87171'
            }}
            title={isConfigured ? "Supabase Connected" : "Supabase Not Configured"}
          >
            <span className={`w-2 h-2 rounded-full ${isConfigured ? 'bg-emerald-400 animate-pulse' : 'bg-red-500'}`} />
            <span className="hidden md:inline">{isConfigured ? 'Live' : 'No Config'}</span>
          </div>

          {/* User profile & Role Badge */}
          {user && (
            <div className="flex items-center space-x-3 pl-2 border-l border-zinc-800">
              <div className="flex items-center space-x-2.5">
                <div className="w-8 h-8 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-sm font-bold text-zinc-200">
                  {displayName.charAt(0).toUpperCase()}
                </div>

                <div className="hidden sm:block text-left">
                  <div className="flex items-center space-x-2">
                    <span className="text-xs font-semibold text-zinc-200 max-w-[120px] truncate">
                      {displayName}
                    </span>

                    {/* Role badge */}
                    {isAdmin ? (
                      <span className="inline-flex items-center space-x-1 px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 shadow-sm shadow-emerald-500/10">
                        <Shield className="w-3 h-3 text-emerald-400" />
                        <span>Admin</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center space-x-1 px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase rounded-md bg-indigo-500/15 text-indigo-300 border border-indigo-500/40">
                        <User className="w-3 h-3 text-indigo-400" />
                        <span>Contributor</span>
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-zinc-400 truncate max-w-[150px]">
                    {displayEmail}
                  </p>
                </div>
              </div>

              {/* Logout button */}
              <button
                onClick={signOut}
                className="p-2 text-zinc-400 hover:text-rose-300 hover:bg-rose-950/30 rounded-lg border border-transparent hover:border-rose-900/50 transition-colors"
                title="Sign Out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
