import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { LogOut, Shield, User } from 'lucide-react';

interface NavbarProps {
  adminViewMode?: 'all' | 'mine';
  onAdminViewModeChange?: (mode: 'all' | 'mine') => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  adminViewMode = 'all',
  onAdminViewModeChange,
}) => {
  const { user, profile, role, signOut, isConfigured } = useAuth();
  const [logoError, setLogoError] = useState(false);

  const displayName = profile?.full_name || user?.email?.split('@')[0] || 'User';
  const displayEmail = user?.email || profile?.email || '';
  const isAdmin = role === 'admin';

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[#262626] bg-black/95 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        {/* Brand / Logo */}
        <div className="flex items-center space-x-3">
          <div className="h-9 w-9 rounded-lg bg-black border border-zinc-800 flex items-center justify-center overflow-hidden shrink-0">
            {!logoError ? (
              <img
                src="/craftly-logo.png"
                alt="Craftly"
                onError={() => setLogoError(true)}
                className="w-full h-full object-contain p-0.5"
              />
            ) : (
              <span className="font-pacifico text-white text-lg">C</span>
            )}
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-pacifico text-xl text-white tracking-wide">
                Craftly
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded font-mono font-bold bg-[#18181b] text-zinc-300 border border-zinc-700 uppercase">
                Corpus Gen
              </span>
            </div>
            <p className="text-[10px] text-zinc-400 font-mono tracking-tight hidden sm:block">
              High-throughput dataset archive ingest
            </p>
          </div>
        </div>

        {/* Right side controls */}
        <div className="flex items-center space-x-3 sm:space-x-4">
          {/* Admin toggle between All vs My Uploads */}
          {isAdmin && onAdminViewModeChange && (
            <div className="hidden sm:flex items-center p-0.5 bg-[#121212] rounded-lg border border-[#262626] text-xs">
              <button
                onClick={() => onAdminViewModeChange('all')}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${
                  adminViewMode === 'all'
                    ? 'bg-white text-black shadow-sm'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                All Uploads
              </button>
              <button
                onClick={() => onAdminViewModeChange('mine')}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${
                  adminViewMode === 'mine'
                    ? 'bg-white text-black shadow-sm'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                My Uploads
              </button>
            </div>
          )}

          {/* Connection status badge (Monochrome) */}
          <div 
            className="flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border border-zinc-800 bg-[#0a0a0a]"
            title={isConfigured ? "Supabase Connected" : "Supabase Not Configured"}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${isConfigured ? 'bg-white' : 'bg-zinc-600'}`} />
            <span className="text-zinc-300 hidden md:inline">{isConfigured ? 'Live' : 'No Config'}</span>
          </div>

          {/* User profile & Role Badge */}
          {user && (
            <div className="flex items-center space-x-3 pl-2 border-l border-[#262626]">
              <div className="flex items-center space-x-2.5">
                <div className="w-7 h-7 rounded-full bg-[#18181b] border border-zinc-700 flex items-center justify-center text-xs font-bold text-white">
                  {displayName.charAt(0).toUpperCase()}
                </div>

                <div className="hidden sm:block text-left">
                  <div className="flex items-center space-x-2">
                    <span className="text-xs font-medium text-white max-w-[120px] truncate">
                      {displayName}
                    </span>

                    {/* Role badge (Monochrome) */}
                    {isAdmin ? (
                      <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 text-[9px] font-mono font-bold tracking-wider uppercase rounded bg-white text-black">
                        <Shield className="w-2.5 h-2.5" />
                        <span>Admin</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 text-[9px] font-mono font-bold tracking-wider uppercase rounded bg-[#18181b] text-zinc-300 border border-zinc-700">
                        <User className="w-2.5 h-2.5 text-zinc-400" />
                        <span>Contributor</span>
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-zinc-400 font-mono truncate max-w-[140px]">
                    {displayEmail}
                  </p>
                </div>
              </div>

              {/* Logout button */}
              <button
                onClick={signOut}
                className="p-1.5 text-zinc-400 hover:text-white hover:bg-zinc-900 rounded-md border border-transparent hover:border-zinc-800 transition-colors"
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
